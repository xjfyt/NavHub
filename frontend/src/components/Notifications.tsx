import { Toaster } from "sonner";
import { useI18n } from "../i18n";
import "./notifications.css";

export function Notifications() {
  const { lang } = useI18n();
  return (
    <Toaster
      className="nh-notices"
      containerAriaLabel={lang === "zh" ? "操作通知" : "Notifications"}
      position="top-center"
      offset={18}
      mobileOffset={12}
      gap={8}
      expand
      visibleToasts={2}
    />
  );
}
