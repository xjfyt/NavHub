export const channels = {
  feishu: "飞书",
  wecom: "企业微信",
  telegram: "Telegram",
  smtp: "SMTP 邮件",
};
export type Channel = keyof typeof channels;
export const intents = {
  triage: "告警分诊",
  capacity: "容量分析",
  backup: "备份检查",
};
export type Intent = keyof typeof intents;
export interface Review {
  nonce: string;
  prompt: string;
  host: string;
  model: string;
}
export interface Overview {
  summary: {
    hosts: number;
    active: number;
    backups: number;
    failedBackups: number;
    peakCpu: number | null;
    peakMemory: number | null;
    peakDisk: number | null;
    open: number;
    urgent: number;
    outages: number;
    certificate: number;
    docker: number;
    recoveries: number;
  };
  channels: {
    kind: Channel;
    ready: boolean;
    enabled: boolean;
    failures: number;
    lastSent: number | null;
  }[];
  daily: {
    hourUtc: number;
    nextAt: number;
    lastSent: number | null;
    report: string | null;
  } | null;
  assistant: {
    provider: string;
    host: string;
    model: string;
    ready: boolean;
  } | null;
}

export const beijingHour = (utc: number) =>
  String((utc + 8) % 24).padStart(2, "0") + ":00";

export function example(): Overview {
  return {
    summary: {
      hosts: 4,
      active: 4,
      backups: 3,
      failedBackups: 1,
      peakCpu: 67,
      peakMemory: 81,
      peakDisk: 44,
      open: 2,
      urgent: 1,
      outages: 0,
      certificate: 1,
      docker: 0,
      recoveries: 3,
    },
    channels: [
      {
        kind: "feishu",
        ready: true,
        enabled: true,
        failures: 0,
        lastSent: null,
      },
      {
        kind: "smtp",
        ready: true,
        enabled: false,
        failures: 0,
        lastSent: null,
      },
    ],
    daily: null,
    assistant: {
      provider: "demo",
      host: "example.invalid",
      model: "演示模型",
      ready: true,
    },
  };
}
