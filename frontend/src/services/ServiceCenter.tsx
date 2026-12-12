import { lazy, Suspense, useState } from "react";
import { toast } from "sonner";
import { ApiError } from "../api";
import { confirmDialog } from "../components/Dialogs";
import { Icon } from "../components/Icon";
import { Modal, ModalClose } from "../components/Modal";
import { useDirectory } from "./useDirectory";
import { useWorkspace } from "../hooks/useWorkspace";
import type { IconView } from "../types";
import { friendlyUiError } from "../widgets/widgetErrors";
import { serviceApi, type Network, type Service } from "./api";
import { ServiceEditor } from "./ServiceEditor";
import { ServiceOverview } from "./ServiceOverview";
import "./center.css";
import "./workbench.css";
import { SpaceEditor } from "./SpaceEditor";
import { Insights } from "./Insights";
import { sections, inSpace, savedNetwork, type View } from "./workbench";
import type { Space } from "./api";
const Integrations = lazy(() => import("./integrations"));
const Monitor = lazy(() => import("./monitor"));
const Fleet = lazy(() => import("./fleet"));
const Portal = lazy(() => import("./portal"));
const Connectors = lazy(() => import("./connectors"));

type Editor = { id?: string; source?: IconView };
interface Props {
  onCommands?: () => void;
  admin?: boolean;
  initialView?: View;
  initialId?: string;
  initialSpace?: string;
  source?: IconView;
  onClose?: () => void;
}
export default function ServiceCenter({
  onCommands,
  admin = false,
  initialView = "overview",
  initialId = "",
  initialSpace,
  source,
  onClose,
}: Props) {
  const { me, workspace } = useWorkspace();
  const { directory, error, refreshing, refresh, followUp } = useDirectory();
  const [created, setCreated] = useState(initialId);
  const privileged = me?.role === "admin" || me?.role === "superadmin";
  const [expanded, expand] = useState(false);
  const [view, setView] = useState<View>(initialView);
  const tabs = sections(privileged);
  const page = tabs.some((v) => v.id === view) ? view : "overview";
  const spaceKey = "navhub.space." + me?.id;
  const [spaceId, setSpace] = useState(() => {
    if (initialSpace !== undefined) return initialSpace;
    if (initialId || source) return "";
    try {
      return localStorage.getItem(spaceKey) ?? "";
    } catch {
      return "";
    }
  });
  const pick = (id: string) => {
    setSpace(id);
    setCreated("");
    try {
      localStorage.setItem(spaceKey, id);
    } catch {
      /* per-session */
    }
  };
  const [managing, manage] = useState<{ space?: Space } | null>(null);
  const space = directory?.spaces?.find((s) => s.id === spaceId);
  const scoped = directory && inSpace(directory, space);
  const [editor, edit] = useState<Editor | null>(source ? { source } : null);
  const key = "navhub.service.network." + me?.id;
  const [network, choose] = useState<Network>(() => savedNetwork(me?.id ?? ""));
  const changeNetwork = (n: Network) => {
    choose(n);
    try {
      localStorage.setItem(key, n);
    } catch {
      /* Keep the selection for this session. */
    }
  };
  const remove = async (item: Service) => {
    if (
      !(await confirmDialog(
        "确定删除「" + item.name + "」？原桌面图标将保留。",
        "删除服务",
        { danger: true },
      ))
    )
      return;
    try {
      await serviceApi.remove(item.id);
      toast.success("服务已删除");
    } catch (e) {
      toast.error(friendlyUiError(e, "删除失败"));
    }
    await refresh();
  };
  const check = async (item: Service) => {
    try {
      await serviceApi.check(item.id);
      toast.success("已安排检查");
      followUp();
    } catch (e) {
      toast.error(
        e instanceof ApiError && e.status === 429
          ? "检查过于频繁，请稍后再试"
          : friendlyUiError(e, "无法检查服务"),
      );
      await refresh();
    }
  };
  const current = directory?.items.find(
    (i) => i.id === editor?.id && i.canEdit,
  );
  const spacePicker = (
    <div className="wb-actions wb-spaces">
      <select
        aria-label="当前空间"
        value={space?.id ?? ""}
        onChange={(e) => pick(e.target.value)}
      >
        <option value="">全部服务</option>
        {directory?.spaces?.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
            {s.canEdit ? "" : " · " + s.owner}
          </option>
        ))}
      </select>
      {space?.canEdit && (
        <button
          aria-label="管理空间"
          title="管理空间"
          className="wb-button"
          type="button"
          onClick={() => manage({ space })}
        >
          <Icon name="settings" size={16} />
        </button>
      )}
      <button
        className="wb-button"
        type="button"
        title="新建空间或导入模板"
        aria-label="新建空间"
        onClick={() => manage({})}
      >
        <Icon name="plus" size={16} />
        空间
      </button>
    </div>
  );
  const body = (
    <>
      <header className="service-title wb-head">
        <h2>
          <span className="wb-brand">
            <Icon name="activity" size={21} stroke={2.1} />
          </span>
          服务中心
        </h2>
        {directory && (
          <nav aria-label="工作台功能" className="wb-actions wb-tabs">
            {tabs.map((tab) => (
              <button
                type="button"
                className="wb-button"
                aria-current={page === tab.id ? "page" : undefined}
                key={tab.id}
                onClick={() => setView(tab.id)}
              >
                <Icon name={tab.icon} size={16} />
                {tab.id === "portal" &&
                (!privileged || me?.servicePublishingAllowed === false)
                  ? "服务拓扑"
                  : tab.label}
              </button>
            ))}
          </nav>
        )}
        <div className="wb-tools">
          {onCommands && (
            <button
              type="button"
              aria-label="全局搜索"
              title="全局搜索 · Alt + K"
              onClick={onCommands}
            >
              <Icon name="search" size={17} />
            </button>
          )}
          {!admin && (
            <>
              <button
                type="button"
                aria-label={expanded ? "还原窗口" : "放大窗口"}
                title={expanded ? "还原窗口" : "放大窗口"}
                onClick={() => expand(!expanded)}
              >
                {expanded ? (
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M4 14h6v6m10-10h-6V4M3 21l7-7m4-4 7-7" />
                  </svg>
                ) : (
                  <Icon name="maximize" size={16} />
                )}
              </button>
              <ModalClose aria-label="关闭服务中心">
                <Icon name="close" size={18} />
              </ModalClose>
            </>
          )}
        </div>
      </header>
      {error && (
        <div className="service-error" role="alert">
          {error}
          {directory && "，当前为上次结果"}{" "}
          <button type="button" onClick={refresh}>
            重试
          </button>
        </div>
      )}
      {directory && scoped ? (
        <>
          {page === "insights" && <div className="wb-nav">{spacePicker}</div>}
          <Suspense
            fallback={
              <div className="service-loading" role="status">
                加载中…
              </div>
            }
          >
            {page === "overview" && (
              <ServiceOverview
                spacePicker={spacePicker}
                onDiscover={
                  privileged ? () => setView("connectors") : undefined
                }
                onShowAll={space ? () => pick("") : undefined}
                onManageSpace={
                  space?.canEdit ? () => manage({ space }) : undefined
                }
                key={(space?.id ?? "") + created}
                initialSelection={created}
                directory={scoped}
                network={network}
                onNetwork={changeNetwork}
                onCreate={() => edit({})}
                onEdit={(s) => edit({ id: s.id })}
                onDelete={remove}
                onCheck={check}
                onRefresh={refresh}
                refreshing={refreshing}
                admin={admin}
              />
            )}
            {page === "insights" && (
              <Insights
                directory={scoped}
                network={network}
                title={space?.name ?? "全部服务"}
                select={(id) => {
                  setCreated(id);
                  setView("overview");
                }}
              />
            )}
            {page === "portal" && (
              <Portal
                directory={directory}
                privileged={
                  privileged && me?.servicePublishingAllowed !== false
                }
              />
            )}
            {page === "monitor" && privileged && (
              <Monitor
                onCheck={check}
                targets={directory.targets}
                services={directory.items}
                refreshServices={refresh}
                onDevices={() => setView("fleet")}
                onService={(id) => {
                  pick("");
                  setCreated(id);
                  setView("overview");
                }}
              />
            )}
            {page === "integrations" && privileged && <Integrations />}
            {page === "fleet" && privileged && <Fleet />}
            {page === "connectors" && privileged && (
              <Connectors directory={directory} onRefresh={refresh} />
            )}
          </Suspense>
        </>
      ) : (
        !error && (
          <div className="service-loading" role="status">
            正在读取服务…
          </div>
        )
      )}
    </>
  );
  return (
    <>
      {admin ? (
        <div className="wb-admin">{body}</div>
      ) : (
        <Modal
          overlayClassName="service-overlay"
          className={
            "service-window wb-window" + (expanded ? " wb-expanded" : "")
          }
          title="服务中心"
          onClose={() => onClose?.()}
        >
          {body}
        </Modal>
      )}
      {directory && managing && (
        <SpaceEditor
          directory={directory}
          privileged={privileged}
          space={managing.space}
          close={() => manage(null)}
          done={(id) => {
            manage(null);
            pick(id);
            setView("overview");
            void refresh();
          }}
        />
      )}
      {directory && editor && (!editor.id || current) && (
        <ServiceEditor
          directory={directory}
          item={current}
          source={
            editor.source && {
              name: editor.source.name,
              url: editor.source.url,
              category:
                workspace.groups.find((g) => g.id === editor.source?.groupId)
                  ?.name ?? "",
            }
          }
          privileged={privileged}
          onClose={() => edit(null)}
          onSave={async (draft) => {
            if (current) await serviceApi.edit(current.id, draft);
            else {
              const added = await serviceApi.create(draft);
              if (
                space?.canEdit &&
                !space.readers.length &&
                space.serviceIds.length < 256
              ) {
                try {
                  await serviceApi.saveSpace(
                    {
                      name: space.name,
                      revision: space.revision,
                      readers: [],
                      serviceIds: [...space.serviceIds, added.id],
                    },
                    space.id,
                  );
                } catch {
                  pick("");
                  toast.error("服务已保存到全部服务，空间已变化，请重新选择");
                }
              } else if (space) {
                pick("");
                toast.info("新服务已保存到全部服务");
              }
              setCreated(added.id);
            }
            edit(null);
            toast.success(current ? "服务已更新" : "已加入服务中心");
            await refresh();
            if (!draft.maintenance && (draft.localTarget || draft.publicTarget))
              followUp();
          }}
        />
      )}
    </>
  );
}
