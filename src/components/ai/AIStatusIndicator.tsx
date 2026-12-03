import { AlertTriangle, CheckCircle2, Clock, Info } from 'lucide-react';
import type { AIStatusInfo } from '../../types/portal';

interface AIStatusIndicatorProps {
  status: AIStatusInfo | null;
  loading: boolean;
}

export function AIStatusIndicator({ status, loading }: AIStatusIndicatorProps) {
  if (loading) {
    return (
      <span className="text-xs text-slate-500 whitespace-nowrap">
        Checking AI availability…
      </span>
    );
  }

  if (!status) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-amber-700 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5" />
        <span>Status unavailable</span>
      </span>
    );
  }

  if (!status.enabled) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-amber-700 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5" />
        <span>AI Disabled by Administrator</span>
      </span>
    );
  }

  if (!status.configured) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-red-700 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5" />
        <span>Not configured · Contact Administrator</span>
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
      {status.circuitOpen ? (
        <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium whitespace-nowrap">
          <Clock className="w-3.5 h-3.5" />
          <span>
            High Demand · Retry in {Math.max(1, status.circuitRetryAfterSec)}s
          </span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Ready</span>
        </span>
      )}
      <span aria-hidden="true">·</span>
      <span className="font-mono text-slate-700 whitespace-nowrap">
        Limit: {status.rateLimitPerMinute} req/min
      </span>
      {status.fallbackModelConfigured && (
        <>
          <span aria-hidden="true">·</span>
          <span className="text-slate-500 whitespace-nowrap">Failover enabled</span>
        </>
      )}
      {status.demoMode && (
        <>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 text-amber-700 whitespace-nowrap">
            <Info className="w-3.5 h-3.5" />
            <span>Demo data mode active</span>
          </span>
        </>
      )}
    </div>
  );
}
