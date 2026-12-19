import 'dart:convert';

import 'package:cookie_jar/cookie_jar.dart';

import 'offline_cipher.dart';
import 'secure_store.dart';

/// Platform-protected encrypted cookie storage for [PersistCookieJar].
///
/// Cookie records (`attendly_private_erp`) are sealed with AES-256-GCM via
/// [OfflineCipher] using a 256-bit key stored in Android Keystore /
/// EncryptedSharedPreferences. Plaintext ERP passwords are never stored.
class EncryptedCookieStorage implements Storage {
  EncryptedCookieStorage(this._secureStore, this._cipher);

  final SecureStore _secureStore;
  final OfflineCipher _cipher;

  static const _entryPrefix = 'attendly.cookiejar.v1.';
  static const _keyIndexKey = 'attendly.cookiejar.v1.__index';
  Future<void> _indexTail = Future<void>.value();

  Future<T> _runIndexExclusive<T>(Future<T> Function() action) {
    final next = _indexTail.then((_) => action(), onError: (_) => action());
    _indexTail = next.then((_) {}, onError: (_) {});
    return next;
  }

  @override
  Future<void> init(bool persistSession, bool ignoreExpires) async {
    // No filesystem paths required; FlutterSecureStorage initializes lazily.
  }

  String _storageKey(String key) => '$_entryPrefix$key';

  @override
  Future<String?> read(String key) async {
    final raw = await _secureStore.readCookieBlob(_storageKey(key));
    if (raw == null || raw.isEmpty) return null;
    final decrypted = await _cipher.decryptString(raw, aad: 'cookiejar::$key');
    return decrypted;
  }

  @override
  Future<void> write(String key, String value) async {
    final sealed = await _cipher.encryptString(value, aad: 'cookiejar::$key');
    await _secureStore.writeCookieBlob(_storageKey(key), sealed);
    await _registerKey(key);
  }

  @override
  Future<void> delete(String key) async {
    await _secureStore.deleteCookieBlob(_storageKey(key));
    await _unregisterKey(key);
  }

  @override
  Future<void> deleteAll(List<String> keys) => _runIndexExclusive(() async {
        final tracked = await _readTrackedKeys();
        final combined = <String>{...keys, ...tracked};
        for (final k in combined) {
          await _secureStore.deleteCookieBlob(_storageKey(k));
        }
        await _secureStore.deleteCookieBlob(_keyIndexKey);
      });

  Future<Set<String>> _readTrackedKeys() async {
    try {
      final raw = await _secureStore.readCookieBlob(_keyIndexKey);
      if (raw == null || raw.isEmpty) return <String>{};
      final clear = await _cipher.decryptString(raw, aad: 'cookiejar::__index');
      if (clear == null || clear.isEmpty) return <String>{};
      final decoded = jsonDecode(clear);
      if (decoded is List) {
        return decoded.map((e) => e.toString()).toSet();
      }
    } catch (_) {
      // Fall back to empty tracked set cleanly.
    }
    return <String>{};
  }

  Future<void> _registerKey(String key) => _runIndexExclusive(() async {
        final current = await _readTrackedKeys();
        if (current.add(key)) {
          final sealed = await _cipher.encryptString(
            jsonEncode(current.toList(growable: false)),
            aad: 'cookiejar::__index',
          );
          await _secureStore.writeCookieBlob(_keyIndexKey, sealed);
        }
      });

  Future<void> _unregisterKey(String key) => _runIndexExclusive(() async {
        final current = await _readTrackedKeys();
        if (current.remove(key)) {
          if (current.isEmpty) {
            await _secureStore.deleteCookieBlob(_keyIndexKey);
          } else {
            final sealed = await _cipher.encryptString(
              jsonEncode(current.toList(growable: false)),
              aad: 'cookiejar::__index',
            );
            await _secureStore.writeCookieBlob(_keyIndexKey, sealed);
          }
        }
      });
}
