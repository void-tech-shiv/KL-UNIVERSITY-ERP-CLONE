import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/config/feature_flags.dart';
import '../../../core/providers/core_providers.dart';
import '../data/cloud_v8_repository.dart';

final cloudV8RepositoryProvider = Provider<CloudV8Repository>((ref) {
  return CloudV8Repository(ref.watch(apiClientProvider));
});

class RemoteFeatureFlagsNotifier extends StateNotifier<RemoteFeatureFlags> {
  RemoteFeatureFlagsNotifier(this._ref) : super(const RemoteFeatureFlags());

  final Ref _ref;

  Future<RemoteFeatureFlags> refresh({bool forceRefresh = false}) async {
    final flags = await _ref
        .read(cloudV8RepositoryProvider)
        .fetchFeatureFlags(forceRefresh: forceRefresh);
    if (mounted) state = flags;
    return flags;
  }
}

final remoteFeatureFlagsProvider =
    StateNotifierProvider<RemoteFeatureFlagsNotifier, RemoteFeatureFlags>((ref) {
  return RemoteFeatureFlagsNotifier(ref);
});

final androidAdsProvider = FutureProvider<List<PublicAdModel>>((ref) async {
  final flags = ref.watch(remoteFeatureFlagsProvider);
  if (!flags.advertisements) return const [];
  return ref.read(cloudV8RepositoryProvider).fetchAndroidAds();
});
