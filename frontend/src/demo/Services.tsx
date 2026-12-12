import { useState } from "react";
import { toast } from "sonner";
import { Icon } from "../components/Icon";
import { Modal, ModalClose } from "../components/Modal";
import { useDirectory } from "../services/useDirectory";
import { ServiceOverview } from "../services/ServiceOverview";
import Monitor from "../services/monitor";
import Integrations from "../services/integrations";
import { Insights } from "../services/Insights";
import Connectors from "../services/connectors";
import { views } from "../services/workbench";
import type { Network } from "../services/api";
import "../services/center.css";
import "../services/workbench.css";

const tabs = views.filter((v) => v.id !== "fleet" && v.id !== "portal");
const noop = () => {};

export default function DemoServices({ onClose }: { onClose: () => void }) {
  const { directory, refresh, refreshing } = useDirectory();
  const [page, setPage] = useState<(typeof tabs)[number]["id"]>("overview");
  const [selected, setSelected] = useState("");
  const [network, chooseNetwork] = useState<Network>("auto");
  const [expanded, expand] = useState(false);
  const select = (id: string) => {
    setSelected(id);
    setPage("overview");
  };
  const simulate = async () => {
    await refresh();
    toast.success("已刷新模拟数据");
  };
  return (
    <Modal
      title="服务中心"
      overlayClassName="service-overlay"
      className={"service-window wb-window" + (expanded ? " wb-expanded" : "")}
      onClose={onClose}
    >
      <header className="service-title wb-head">
        <h2>
          <span className="wb-brand">
            <Icon name="activity" size={21} />
          </span>
          服务中心
        </h2>
        <nav className="wb-actions wb-tabs" aria-label="工作台功能">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className="wb-button"
              aria-current={page === tab.id ? "page" : undefined}
              onClick={() => setPage(tab.id)}
            >
              <Icon name={tab.icon} size={16} />
              {tab.label}
            </button>
          ))}
        </nav>
        <div className="wb-tools">
          <small style={{ alignSelf: "center", marginRight: 8 }}>
            模拟数据
          </small>
          <button
            type="button"
            aria-label={expanded ? "还原窗口" : "放大窗口"}
            onClick={() => expand(!expanded)}
          >
            <Icon name="maximize" size={16} />
          </button>
          <ModalClose aria-label="关闭服务中心">
            <Icon name="close" size={18} />
          </ModalClose>
        </div>
      </header>
      {directory && (
        <>
          {page === "overview" && (
            <ServiceOverview
              key={selected}
              initialSelection={selected}
              directory={directory}
              network={network}
              onNetwork={chooseNetwork}
              onRefresh={refresh}
              refreshing={refreshing}
              onCreate={noop}
              onDelete={noop}
              onEdit={noop}
              onCheck={simulate}
              admin={false}
            />
          )}
          {page === "monitor" && (
            <Monitor
              targets={directory.targets}
              services={directory.items}
              onCheck={simulate}
              refreshServices={refresh}
              onDevices={noop}
              onService={select}
            />
          )}
          {page === "integrations" && <Integrations />}
          {page === "insights" && (
            <Insights
              directory={directory}
              network={network}
              title="示例工作台"
              select={select}
            />
          )}
          {page === "connectors" && (
            <Connectors directory={directory} onRefresh={refresh} />
          )}
        </>
      )}
    </Modal>
  );
}
