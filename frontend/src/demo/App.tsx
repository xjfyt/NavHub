import { Notifications } from "../components/Notifications";
import { WorkspaceScreen } from "../WorkspaceScreen";
import { demoDesktop } from "./desktop";
const workspace = demoDesktop();
const noop = () => {};
export function App() {
  return (
    <>
      <WorkspaceScreen
        me={null}
        workspace={workspace}
        onReload={noop}
        onLogout={noop}
        onRequestLogin={noop}
      />
      <Notifications />
    </>
  );
}
