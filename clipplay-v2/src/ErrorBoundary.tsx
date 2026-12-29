import { Component, type ReactNode } from 'react';
import { reportError } from './lib/telemetry.ts';

export class ErrorBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  override componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    reportError(error, 'react', { component: (info.componentStack ?? '').trim().split('\n')[0] ?? '' });
  }
  override render() {
    if (!this.state.broken) return this.props.children;
    return <main className="page broken" role="alert"><p>화면에 문제가 생겼어요. 문제는 자동으로 기록했어요.</p><button className="button" onClick={() => location.assign('/')}>처음 화면으로</button></main>;
  }
}
