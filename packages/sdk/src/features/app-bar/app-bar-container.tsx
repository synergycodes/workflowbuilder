import { useRef } from 'react';

import styles from './app-bar.module.css';
import './variables.css';

import { useIsBuiltInControlVisible } from '../ui-extensions/built-in-controls-context';
import { Controls } from './components/controls/controls';
import { ProjectSelection } from './components/project-selection/project-selection';
import { Toolbar } from './components/toolbar/toolbar';
import { useEditorHeaderBottom } from './use-editor-header-bottom';

/**
 * Editor header with the toolbar, the workflow name and the editor controls. Mount
 * via `<WorkflowBuilder.EditorHeader />` (or the named `<WorkflowBuilderEditorHeader />`
 * export) inside a custom layout; the default layout already includes it.
 *
 * @category Components
 */
export function AppBarContainer() {
  const isLogoVisible = useIsBuiltInControlVisible('logo');
  const headerRef = useRef<HTMLDivElement>(null);
  useEditorHeaderBottom(headerRef);

  return (
    <div className={styles['app-bar']}>
      <div
        ref={headerRef}
        className={isLogoVisible ? styles['container'] : `${styles['container']} ${styles['without-logo']}`}
      >
        <Toolbar />
        <ProjectSelection />
        <Controls />
      </div>
    </div>
  );
}
