import type { ComponentProps } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { WorkspaceShell } from './WorkspaceShell';

/**
 * The signed-in workspace and Google Maps, loaded as a separate bundle.
 * Landing page visitors never download either until they open the workspace.
 */
export default function WorkspaceRoot(props: ComponentProps<typeof WorkspaceShell>) {
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  if (!mapsApiKey) return <WorkspaceShell {...props} />;
  return (
    <APIProvider
      apiKey={mapsApiKey}
      libraries={['places', 'marker', 'geometry']}
      language="en"
      region="US"
    >
      <WorkspaceShell {...props} />
    </APIProvider>
  );
}
