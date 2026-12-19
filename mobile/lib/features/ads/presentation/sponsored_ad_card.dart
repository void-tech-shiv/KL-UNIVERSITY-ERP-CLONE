import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/attendly_card.dart';
import '../../cloud_sync/data/cloud_v8_repository.dart';
import '../../cloud_sync/presentation/cloud_v8_providers.dart';

class SponsoredAdCard extends ConsumerStatefulWidget {
  const SponsoredAdCard({
    super.key,
    required this.placement,
  });

  final String placement;

  @override
  ConsumerState<SponsoredAdCard> createState() => _SponsoredAdCardState();
}

class _SponsoredAdCardState extends ConsumerState<SponsoredAdCard> {
  final Set<String> _impressedIds = {};

  @override
  Widget build(BuildContext context) {
    final flags = ref.watch(remoteFeatureFlagsProvider);
    if (!flags.advertisements) return const SizedBox.shrink();

    final adsAsync = ref.watch(androidAdsProvider);
    final ads = adsAsync.valueOrNull ?? const <PublicAdModel>[];
    final ad = ads.cast<PublicAdModel?>().firstWhere(
          (a) => a?.placement == widget.placement,
          orElse: () => null,
        );
    if (ad == null) return const SizedBox.shrink();

    if (!_impressedIds.contains(ad.id)) {
      _impressedIds.add(ad.id);
      Future.microtask(
        () => ref.read(cloudV8RepositoryProvider).trackAdEvent('impression'),
      );
    }

    final c = context.colors;
    return AttendlyCard(
      padding: const EdgeInsets.all(12),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: () async {
          final uri = Uri.tryParse(ad.destinationUrl);
          if (uri == null || uri.scheme != 'https') return;
          ref.read(cloudV8RepositoryProvider).trackAdEvent('click');
          await launchUrl(uri, mode: LaunchMode.externalApplication);
        },
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                  decoration: BoxDecoration(
                    color: c.textSecondary.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    'SPONSORED',
                    style: TextStyle(
                      fontSize: 9.5,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.6,
                      color: c.textSecondary,
                    ),
                  ),
                ),
                const Spacer(),
                Icon(Icons.open_in_new_rounded, size: 15, color: c.textSecondary),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              ad.title,
              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5),
            ),
            const SizedBox(height: 3),
            Text(
              ad.description,
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
  }
}
