import { Component, type ReactNode } from 'react';
import i18n from './i18n';

/** Shows a message in place of a part that broke, so the page is never blank. */
export class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="broken" role="alert">
        <p>{i18n.t('web.failed')}</p>
        <button type="button" className="btn main" onClick={() => location.reload()}>{i18n.t('web.retry')}</button>
      </div>
    );
  }
}
