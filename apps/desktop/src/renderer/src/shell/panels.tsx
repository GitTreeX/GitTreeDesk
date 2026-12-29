import type { JSX } from 'react'
import { BranchIcon, FolderIcon, SearchIcon } from '../components/icons'
import { SearchSidebar } from '../components/SearchSidebar'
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
    icon: <FolderIcon className="size-5" />,
    render: () => <ExplorerSidebar />
  },
  search: {
    labelKey: 'activity.search',
    icon: <SearchIcon className="size-5" />,
    render: () => <SearchSidebar />
  },
  scm: {
    labelKey: 'activity.scm',
    icon: <BranchIcon className="size-5" />,
    render: () => <ScmSidebar />
  }
}