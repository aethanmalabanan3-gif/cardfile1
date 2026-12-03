import { useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, formatPHP } from '../../utils/api';
import {
  analyzeStudentCsv,
  serializeStudentsToCsv,
  triggerCsvDownload,
  type CsvPreviewAnalysis,
  type ExportableStudentRow,
} from '../../utils/csv';
import type { CsvImportResult } from '../../types/portal';

interface StudentCsvPanelProps {
  students: ExportableStudentRow[];
  onImported: () => Promise<void> | void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function StudentCsvPanel({
  students,
  onImported,
  onNotify,
}: StudentCsvPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [preview, setPreview] = useState<CsvPreviewAnalysis | null>(null);
  const [importing, setImporting] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [lastResult, setLastResult] = useState<CsvImportResult | null>(null);

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const analysis = analyzeStudentCsv(text);
      setSelectedFileName(file.name);
      setPreview(analysis);
      setLastResult(null);

      if (analysis.missingHeaders.length > 0) {
        onNotify(
          'error',
          `CSV missing required column(s): ${analysis.missingHeaders.join(', ')}`,
        );
      } else {
        onNotify(
          'info',
          `Parsed ${analysis.totalDataRows.toLocaleString()} row(s) in ${analysis.parseDurationMs}ms (${analysis.validUniqueRows.length.toLocaleString()} unique valid).`,
        );
      }
    } catch {
      onNotify('error', 'Unable to read the selected CSV file.');
    }
  };

  const executeBatchImport = async (
    analysis: CsvPreviewAnalysis,
    sourceLabel: string,
  ): Promise<boolean> => {
    if (analysis.missingHeaders.length > 0) {
      onNotify(
        'error',
        `Cannot import: missing required headers (${analysis.missingHeaders.join(', ')}).`,
      );
      return false;
    }
    if (analysis.validUniqueRows.length === 0) {
      onNotify('error', 'No valid student records found to import.');
      return false;
    }

    const res = await apiRequest<CsvImportResult>('/api/admin/students/import-csv', {
      method: 'POST',
      body: { rows: analysis.validUniqueRows },
    });

    setLastResult(res);
    setPreview(null);
    setSelectedFileName('');
    await onImported();
    onNotify(
      'success',
      `${sourceLabel}: ${res.insertedCount.toLocaleString()} inserted, ${res.updatedCount.toLocaleString()} updated in ${res.processingTimeMs}ms.`,
    );
    return true;
  };

  const handleConfirmUploadImport = async () => {
    if (!preview) return;
    setImporting(true);
    try {
      await executeBatchImport(preview, selectedFileName || 'CSV Import');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Batch CSV import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleLoadSampleDataset = async () => {
    setLoadingSample(true);
    setLastResult(null);
    try {
      const response = await fetch('/sample_data/cardmri_students_1000.csv', {
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`Failed to fetch sample dataset (HTTP ${response.status}).`);
      }
      const csvText = await response.text();
      const analysis = analyzeStudentCsv(csvText);
      await executeBatchImport(analysis, '1,000-Record Sample Dataset');
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Unable to load 1,000-record sample dataset.',
      );
    } finally {
      setLoadingSample(false);
    }
  };

  const handleExportCsv = () => {
    if (students.length === 0) {
      onNotify('info', 'No student records available to export yet.');
      return;
    }
    const csvContent = serializeStudentsToCsv(students);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `cardmri_students_export_${stamp}.csv`;
    triggerCsvDownload(csvContent, filename);
    onNotify(
      'success',
      `Exported ${students.length.toLocaleString()} student record(s) to ${filename}.`,
    );
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-2.5">
          <FileSpreadsheet className="w-5 h-5 text-[#123D7A] shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display font-semibold text-base text-slate-900">
              Batch Student CSV Import &amp; Export
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Bulk import or export student profiles, GWA, household income brackets, scholarship eligibility, and tuition balances. Duplicate Student IDs are resolved in{' '}
              <span className="font-mono text-slate-700">O(n)</span> time via Hash Map lookup.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileSelected}
            className="hidden"
          />

          <button
            type="button"
            disabled={importing || loadingSample}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium hover:bg-[#174A91] disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV</span>
          </button>

          <button
            type="button"
            disabled={importing || loadingSample}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV ({students.length.toLocaleString()})</span>
          </button>

          <a
            href="/sample_data/cardmri_students_1000.csv"
            download="cardmri_students_1000.csv"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#123D7A]" />
            <span>Download Sample CSV (1,000 Records)</span>
          </a>

          <button
            type="button"
            disabled={importing || loadingSample}
            onClick={handleLoadSampleDataset}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Database className="w-3.5 h-3.5" />
            <span>
              {loadingSample ? 'Loading 1,000 Records…' : 'Load 1,000 Sample Dataset'}
            </span>
          </button>
        </div>
      </div>

      {/* O(n) Map Validation Preview */}
      {preview && (
        <div className="border border-slate-200 rounded-xl bg-slate-50/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-slate-900">
                CSV Validation Preview · <span className="font-mono">{selectedFileName}</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Hash Map O(n) scan completed in{' '}
                <span className="font-mono">{preview.parseDurationMs}ms</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                setSelectedFileName('');
              }}
              className="text-slate-400 hover:text-slate-700 p-1"
              aria-label="Close preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {preview.missingHeaders.length > 0 ? (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                Missing required columns:{' '}
                <span className="font-mono font-semibold">
                  {preview.missingHeaders.join(', ')}
                </span>
                . Expected columns: student_id, full_name, program, year_level, gwa,
                income_bracket, scholarship_status, tuition_balance.
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                  <div className="text-[11px] text-slate-500">Total CSV Rows</div>
                  <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {preview.totalDataRows.toLocaleString()}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                  <div className="text-[11px] text-slate-500">Valid Unique Records</div>
                  <div className="font-mono text-sm font-semibold text-emerald-700 tabular-nums">
                    {preview.validUniqueRows.length.toLocaleString()}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                  <div className="text-[11px] text-slate-500">Duplicate IDs (Map)</div>
                  <div className="font-mono text-sm font-semibold text-amber-700 tabular-nums">
                    {preview.duplicateCount.toLocaleString()}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                  <div className="text-[11px] text-slate-500">Invalid / Skipped Rows</div>
                  <div className="font-mono text-sm font-semibold text-red-700 tabular-nums">
                    {preview.invalidRows.length.toLocaleString()}
                  </div>
                </div>
              </div>

              {preview.duplicateIds.length > 0 && (
                <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                  Duplicate Student IDs automatically collapsed via Map (latest row kept):{' '}
                  <span className="font-mono">
                    {preview.duplicateIds
                      .slice(0, 8)
                      .map((d) => `${d.studentId} (×${d.count})`)
                      .join(', ')}
                    {preview.duplicateIds.length > 8
                      ? ` +${preview.duplicateIds.length - 8} more`
                      : ''}
                  </span>
                </div>
              )}

              {preview.invalidRows.length > 0 && (
                <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-2.5 space-y-1">
                  <div className="font-semibold">
                    Rows skipped due to validation errors ({preview.invalidRows.length}):
                  </div>
                  <div className="font-mono text-[11px] space-y-0.5">
                    {preview.invalidRows.slice(0, 5).map((err) => (
                      <div key={`${err.rowNumber}-${err.studentId}`}>
                        Row {err.rowNumber} ({err.studentId || 'No ID'}): {err.reason}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {preview.validUniqueRows.length > 0 && (
                <div className="overflow-x-auto bg-white border border-slate-200 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-left font-medium px-3 py-2">Student ID</th>
                        <th className="text-left font-medium px-3 py-2">Full Name</th>
                        <th className="text-left font-medium px-3 py-2">Program / Year</th>
                        <th className="text-right font-medium px-3 py-2">GWA</th>
                        <th className="text-left font-medium px-3 py-2">Income Bracket</th>
                        <th className="text-left font-medium px-3 py-2">Status</th>
                        <th className="text-right font-medium px-3 py-2">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.validUniqueRows.slice(0, 5).map((row) => (
                        <tr key={row.studentId}>
                          <td className="px-3 py-2 font-mono font-medium text-slate-900">
                            {row.studentId}
                          </td>
                          <td className="px-3 py-2 text-slate-800">{row.fullName}</td>
                          <td className="px-3 py-2 font-mono text-slate-600">
                            {row.program} · {row.yearLevel}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {row.gwa.toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{row.incomeBracket}</td>
                          <td className="px-3 py-2 font-medium text-[#123D7A]">
                            {row.scholarshipStatus}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatPHP(row.tuitionBalance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => {
                    setPreview(null);
                    setSelectedFileName('');
                  }}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={importing || preview.validUniqueRows.length === 0}
                  onClick={handleConfirmUploadImport}
                  className="px-4 py-2 rounded-lg bg-[#123D7A] text-white text-xs font-medium hover:bg-[#174A91] disabled:opacity-50"
                >
                  {importing
                    ? 'Importing Batch…'
                    : `Confirm Batch Import (${preview.validUniqueRows.length.toLocaleString()} Records)`}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Last Batch Import Summary */}
      {lastResult && !preview && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{lastResult.message}</span>
          </div>
          <div className="font-mono text-[11px] text-emerald-800">
            Inserted {lastResult.insertedCount.toLocaleString()} · Updated{' '}
            {lastResult.updatedCount.toLocaleString()} · Duplicates{' '}
            {lastResult.duplicateCount.toLocaleString()} · {lastResult.processingTimeMs}ms
          </div>
        </div>
      )}
    </div>
  );
}
