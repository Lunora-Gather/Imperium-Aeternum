import { useState } from 'react';
import { getOnboardingStep, nextOnboardingIndex, onboardingProgress, prevOnboardingIndex } from '../gameplay/onboarding';
import { ALL_NAVIGATION_ITEMS, type NavigationTab } from '../gameplay/navigationTabs';
import { useI18n } from '../i18n';
import { useDialogFocus } from './useDialogFocus';

interface Props {
  closeHelp: () => void;
  dismissGuidance: () => void;
  goHelpTab: (tab: NavigationTab) => void;
  startNoviceJourney: () => void;
}

export default function OnboardingDialog({ closeHelp, dismissGuidance, goHelpTab, startNoviceJourney }: Props) {
  const { t } = useI18n();
  const [tutorialStep, setTutorialStep] = useState(0);
  const helpRef = useDialogFocus<HTMLDivElement>(closeHelp);
  const helpProgress = onboardingProgress(tutorialStep);
  const helpStep = getOnboardingStep(tutorialStep);
  return (
    <div className="ia-modal-backdrop" onClick={closeHelp}>
      <div ref={helpRef} className="ia-help-card" tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('第一次玩：六步上手')} onClick={(e) => e.stopPropagation()}>
        <header className="ia-help-head">
          <div className="ia-display ia-help-title">{t('✦ 第一次玩 · 第 {{current}} / {{total}} 步', { current: helpProgress.current, total: helpProgress.total })}</div>
          <button type="button" className="ia-modal-close" onClick={closeHelp} aria-label={t('关闭')}>×</button>
        </header>
        <div className="ia-help-step-title" aria-live="polite" aria-atomic="true">{t(helpStep.title)}</div>
        <div className="ia-help-step-body">{t(helpStep.body)}</div>
        <div className="ia-dash-note" style={{ marginTop: 10 }}>
          {t('推荐页面：{{page}}', { page: t(ALL_NAVIGATION_ITEMS.find((x) => x.id === helpStep.tab)?.label ?? helpStep.tab) })}{helpStep.shortcut ? t(' · 快捷键 {{shortcut}}', { shortcut: helpStep.shortcut }) : ''}
        </div>
        <div className="ia-help-actions ia-onboarding-actions">
          <button className="ia-btn ia-btn--ghost" onClick={dismissGuidance}>{t('不再提示')}</button>
          {tutorialStep > 0 && <button className="ia-btn" onClick={() => setTutorialStep((s) => prevOnboardingIndex(s))}>{t('上一步')}</button>}
          <button className="ia-btn" onClick={() => goHelpTab(helpStep.tab)}>{t(helpStep.cta)}</button>
          {!helpProgress.done ? <button className="ia-btn ia-btn--primary" onClick={() => setTutorialStep((s) => nextOnboardingIndex(s))}>{t('下一步')}</button> : <button className="ia-btn ia-btn--primary" onClick={startNoviceJourney}>{t('开始实战引导')}</button>}
        </div>
      </div>
    </div>
  );
}
