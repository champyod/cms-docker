export interface BulkItemResult {
  codename: string;
  status: 'created' | 'skipped' | 'failed';
  error?: string;
}
