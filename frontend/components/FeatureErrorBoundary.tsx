'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { EmptyState } from './EmptyState';

interface FeatureErrorBoundaryProps {
  featureName: string;
  resetKey?: string | number;
  onRetry?: () => void;
  children: ReactNode;
}

interface FeatureErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
}

function isChunkLoadError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = `${err.name} ${err.message}`;
  return /ChunkLoadError|Loading chunk|dynamically imported module|Failed to fetch/i.test(msg);
}

/**
 * Feature-scoped React Error Boundary that isolates render/chunk crashes
 * without unmounting navigation chrome or clearing authenticated sessions.
 */
export class FeatureErrorBoundary extends Component<
  FeatureErrorBoundaryProps,
  FeatureErrorBoundaryState
> {
  state: FeatureErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
  };

  static getDerivedStateFromError(error: Error): FeatureErrorBoundaryState {
    return {
      hasError: true,
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Keep boundary resilient without logging private student or financial fields.
  }

  componentDidUpdate(prevProps: FeatureErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false });
    }
  }

  private handleRetry = () => {
    this.setState({ hasError: false, isChunkError: false });
    this.props.onRetry?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <EmptyState
          icon={<AlertCircle size={22} />}
          tag={this.state.isChunkError ? 'Connection Interrupted' : `${this.props.featureName} Unavailable`}
          title={`Unable to load ${this.props.featureName}.`}
          description={
            this.state.isChunkError
              ? `A mobile network hiccup or updated app bundle prevented ${this.props.featureName} from loading cleanly. Your session is still active — tap Retry to reload this view.`
              : `Something went wrong while rendering ${this.props.featureName}. Your navigation and session remain safe.`
          }
          action={
            <button type="button" className="at-btn at-btn-primary at-btn-sm" onClick={this.handleRetry}>
              <RefreshCw size={15} /> Retry
            </button>
          }
        />
      );
    }

    return this.props.children;
  }
}
