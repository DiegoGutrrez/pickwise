import type { TFunction } from 'i18next';
import type { ImportStatusView, VariantSummaryView } from '../../../shared/contract';

export function variantLabel(variant: VariantSummaryView, runeName: (id: number) => string): string {
  return variant.name ?? runeName(variant.keystoneId);
}

/** One status line for the import buttons (D-027): what is in the client now. */
export function importStatusText(t: TFunction, status: ImportStatusView): string {
  switch (status.state) {
    case 'importing':
      return t('import.status.importing');
    case 'imported':
      return t(`import.status.imported.${status.what ?? 'both'}`, { page: status.pageName ?? '' });
    case 'changed':
      return t('import.status.changed');
    case 'otherVariant':
      return t('import.status.otherVariant', { page: status.pageName ?? '' });
    case 'failed':
      return t('import.status.failed');
    default:
      return '';
  }
}
