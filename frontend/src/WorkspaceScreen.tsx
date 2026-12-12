import { DesktopStatus } from "./services/desktopStatus";
import { Me, Workspace } from "./types";
import { WorkspaceProvider } from "./hooks/useWorkspace";
import { Shell } from "./components/Shell";

export function WorkspaceScreen(props: {
  me: Me | null;
  revalidating?: boolean;
  workspace: Workspace;
  onReload: () => void;
  onRequestLogin: () => void;
  onLogout: () => void | Promise<void>;
}) {
  const { me, workspace, onRequestLogin, onLogout, onReload } = props;

  return (
    <WorkspaceProvider
      initialMe={me}
      initialWorkspace={workspace}
      onReload={onReload}
    >
      <DesktopStatus me={props.revalidating ? null : me}>
        <Shell
          revalidating={props.revalidating}
          onLogout={onLogout}
          onRequestLogin={onRequestLogin}
        />
      </DesktopStatus>
    </WorkspaceProvider>
  );
}
