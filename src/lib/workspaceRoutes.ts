export type WorkspaceRole = 'host' | 'cleaner';
export type HostTab = 'jobs' | 'properties' | 'cleaners' | 'ledger';
export type CleanerTab = 'board' | 'my_jobs' | 'profile' | 'ledger';

const HOST_TAB_SEGMENTS: Record<HostTab, string> = {
  jobs: '',
  properties: 'properties',
  cleaners: 'cleaners',
  ledger: 'ledger',
};

const CLEANER_TAB_SEGMENTS: Record<CleanerTab, string> = {
  board: '',
  my_jobs: 'jobs',
  profile: 'profile',
  ledger: 'ledger',
};

export function hostTabPath(tab: HostTab): string {
  const segment = HOST_TAB_SEGMENTS[tab];
  return segment ? `/host/${segment}` : '/host';
}

export function cleanerTabPath(tab: CleanerTab): string {
  const segment = CLEANER_TAB_SEGMENTS[tab];
  return segment ? `/cleaner/${segment}` : '/cleaner';
}

export function workspaceRootPath(role: WorkspaceRole): string {
  return role === 'cleaner' ? '/cleaner' : '/host';
}

export interface WorkspaceRoute {
  role: WorkspaceRole;
  hostTab: HostTab;
  cleanerTab: CleanerTab;
}

// `/host`, `/host/ledger`, `/cleaner/profile`… → which workspace and tab. Anything
// else (the landing pages at `/`, `/hosts`, `/cleaners`, `/pricing`) returns null.
export function parseWorkspacePath(pathname: string): WorkspaceRoute | null {
  const parts = pathname.toLowerCase().split('/').filter(Boolean);
  const [root, segment = ''] = parts;
  if (root === 'host') {
    const tab = (Object.keys(HOST_TAB_SEGMENTS) as HostTab[]).find(
      (t) => HOST_TAB_SEGMENTS[t] === segment
    );
    return { role: 'host', hostTab: tab ?? 'jobs', cleanerTab: 'board' };
  }
  if (root === 'cleaner') {
    const tab = (Object.keys(CLEANER_TAB_SEGMENTS) as CleanerTab[]).find(
      (t) => CLEANER_TAB_SEGMENTS[t] === segment
    );
    return { role: 'cleaner', hostTab: 'jobs', cleanerTab: tab ?? 'board' };
  }
  return null;
}
