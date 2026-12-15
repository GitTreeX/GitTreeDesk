import type { JSX } from 'react'
import { BranchIcon, ChangesIcon } from '../components/icons'
import { ExplorerSidebar, ScmSidebar } from '../components/Sidebar'
import type { DockPanelId } from './layout-model'

export interface DockPanelDefinition {
  labelKey: string
  icon: JSX.Element
  render: () => JSX.Element
}

export const DOCK_PANELS: Record<DockPanelId, DockPanelDefinition> = {
  explorer: {
    labelKey: 'activity.tree',
    icon: <BranchIcon className="size-5" />,
    render: () => <ExplorerSidebar />
  },
  scm: {
    labelKey: 'activity.scm',
    icon: <ChangesIcon className="size-5" />,
    render: () => <ScmSidebar />
  }
}
