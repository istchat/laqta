import React from "react";
import { translateNow } from "@openreel/i18n/translate";
import { Button } from "@openreel/ui";


interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
  onError?: (error: Error, errorInfo: React.ErrorInfo) => void;
  /** Panel label, used in the log line so a caught error names its panel. */
  name?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error(
      `[ErrorBoundary] ${this.props.name ?? "panel"} failed to render:`,
      error?.message ?? error,
      errorInfo.componentStack,
    );
    this.props.onError?.(error, errorInfo);
  }

  handleRetry = (): void => {
    this.setState({ hasError: false, error: null });
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="flex flex-col items-center justify-center p-8 text-center bg-background-secondary/50 rounded-lg m-2">
          <span className="font-medium text-red-400 text-sm mb-2">
            {translateNow("This part of the editor could not load")}
          </span>
          <span className="font-normal text-text-muted text-xs mb-4 max-w-xs">
            {translateNow("Try again. If it keeps happening, reopen the project: your saved work is not affected.")}
          </span>
          <Button onClick={this.handleRetry} type="button" aria-label={translateNow("Try again")} className="inline-flex min-w-0 items-center justify-center gap-1.5 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 h-7 hover:text-fg px-4 py-2 bg-primary/20 hover:bg-primary/30 text-primary text-xs rounded transition-colors">
            <span className="truncate">{translateNow("Try again")}</span>
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}

interface PanelErrorBoundaryProps {
  name: string;
  children: React.ReactNode;
  /** For overlays mounted outside a panel slot, where the message would disturb layout. */
  silent?: boolean;
}

export const PanelErrorBoundary: React.FC<PanelErrorBoundaryProps> = ({
  name,
  children,
  silent,
}) => (
  <ErrorBoundary name={name} fallback={silent ? <></> : undefined}>
    {children}
  </ErrorBoundary>
);
