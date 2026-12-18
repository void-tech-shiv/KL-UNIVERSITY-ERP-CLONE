import 'dart:convert';

import 'package:cryptography/cryptography.dart';

import 'secure_store.dart';

/// Authenticated AES-256-GCM offline record cipher backed by a 256-bit key stored in
/// Android Keystore / EncryptedSharedPreferences via [SecureStore].
class OfflineCipher {
  OfflineCipher(this._secureStore);

  final SecureStore _secureStore;
  final AesGcm _aesGcm = AesGcm.with256bits();
  SecretKey? _cachedKey;

  Future<SecretKey> _loadKey() async {
    if (_cachedKey != null) return _cachedKey!;
    final bytes = await _secureStore.readOrCreateOfflineCipherKeyBytes();
    _cachedKey = SecretKey(bytes);
    return _cachedKey!;
  }

  Future<void> clearCachedKey() async {
    _cachedKey = null;
  }

  Future<String> encryptString(String plaintext, {required String aad}) async {
    final key = await _loadKey();
    final box = await _aesGcm.encrypt(
      utf8.encode(plaintext),
      secretKey: key,
      aad: utf8.encode(aad),
    );
    return 'v1:${base64Url.encode(box.nonce)}:${base64Url.encode(box.cipherText)}:${base64Url.encode(box.mac.bytes)}';
  }

  Future<String?> decryptString(String encoded, {required String aad}) async {
    if (!encoded.startsWith('v1:')) {
      // Fail closed: reject unencrypted legacy rows cleanly.
      return null;
    }
    final parts = encoded.split(':');
    if (parts.length != 4) return null;
    try {
      final nonce = base64Url.decode(parts[1]);
      final cipherText = base64Url.decode(parts[2]);
      final macBytes = base64Url.decode(parts[3]);
      final key = await _loadKey();
      final clearBytes = await _aesGcm.decrypt(
        SecretBox(cipherText, nonce: nonce, mac: Mac(macBytes)),
        secretKey: key,
        aad: utf8.encode(aad),
      );
      return utf8.decode(clearBytes);
    } catch (_) {
      return null;
    }
  }
}
