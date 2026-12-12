"""Convert a desired partial desktop into a minimal ordered set of NavHub API calls."""

from copy import deepcopy
import hashlib
import json
from pathlib import Path
import uuid

from client import Error, require, web_url

CATALOG = json.loads((Path(__file__).resolve().parents[1] / "assets/catalog.json").read_text())
SIZES = {"small": (6, 3), "medium": (6, 6), "large": (12, 5)}
ROLES = ("user", "admin", "superadmin", "guest")
ICON_OPTIONS = {
    "size": ("sq", "pill-size", "circle-size", "lg", "lg-4", "lg-9"),
    "imageStyle": ("framed", "plain"),
    "imageRadius": ("rounded", "square"),
    "fontSize": ("sm", "md", "lg"),
    "textAlign": ("left", "center", "right"),
}
STYLE_OPTIONS = {
    "mode": ("auto", "dark", "light"),
    "sidebar": ("pinned", "hidden", "autohide"),
    "sidebarPos": ("left", "right"),
    "iconSize": ("auto", "lg", "md", "sm"),
    "theme": ("dawn", "ocean", "night", "mist", "daylight", "cloud", "sand"),
    "backgroundMode": ("theme", "wallpaper"),
}
RANGES = {
    "sidebarWidth": (48, 84),
    "sidebarGap": (2, 18),
    "iconAreaWidth": (0, 2400),
    "searchWidth": (360, 820),
    "searchOpacity": (0.1, 1),
}
SWITCHES = ("hideIconName", "hideAddIcon", "dockEnabled", "wallpaperShuffle")


def fields(obj, allowed):
    require(isinstance(obj, dict), "需要 JSON 对象")
    invalid = obj.keys() - set(allowed)
    require(not invalid, "无法识别字段 " + ", ".join(sorted(invalid)))


def string(s, name):
    require(isinstance(s, str) and s.strip() and s.strip() == s, f"{name} 需要非空字符串")
    return s


def one(items, label, optional=False):
    matches = list(items)
    require(len(matches) <= 1, f"{label} 不唯一，请指定 ID")
    if matches:
        return matches[0]
    require(optional, f"{label} 未找到，请重读并核对 ID")
    return {}


def diff(current, desired):
    return {k: v for k, v in desired.items() if k not in current or v != current[k]}


def url_key(url):
    # Treat origin and origin/ as equal, preserving path, query and fragment.
    u = web_url(url)
    return (u.scheme, u.netloc.lower(), u.path or "/", u.query, u.fragment)


def same_link(item, key):
    try:
        return url_key(item.get("url")) == key
    except Error:
        return False


def icon_values(item, old):
    fields(
        item,
        (
            "id",
            "name",
            "url",
            "sub",
            "title",
            "cta",
            "letter",
            "color",
            "imageUrl",
            "iframePreview",
            "pin",
            *ICON_OPTIONS,
        ),
    )
    data = {k: v for k, v in item.items() if k not in ("id", "pin")}
    if not old or "name" in data:
        string(data.get("name"), "图标 name")
    if not old or "url" in data:
        host = web_url(data.get("url")).hostname
    if not old and "imageUrl" not in data and "letter" not in data:
        brand = CATALOG["brands"].get(host.lower().removeprefix("www.").rstrip("."))
        if brand:
            data["imageUrl"] = f"/brands/{brand}.svg"
        else:
            data["letter"] = data["name"][0].upper()
    if "imageUrl" in data and data["imageUrl"] is not None:
        url = string(data["imageUrl"], "imageUrl")
        if url.startswith("/brands/"):
            require(
                url in (f"/brands/{b}.svg" for b in CATALOG["brands"].values()),
                "未知内置品牌，请用 catalog 核对",
            )
        elif not url.startswith(("/uploads/", "builtin:", "/api/favicon?")):
            web_url(url)
    for k, v in data.items():
        if k in ICON_OPTIONS:
            require(v in ICON_OPTIONS[k], f"不支持的图标选项 {k}")
        elif k == "color":
            require(type(v) is int and 0 <= v < 2**31, "color 需要非负整数")
        elif k == "iframePreview":
            require(type(v) is bool, "iframePreview 需要布尔值")
        else:
            require(v is None or isinstance(v, str), f"{k} 需要字符串")
    return diff(old, data)


def widget_values(item, old, whitelist):
    fields(item, ("id", "widget", "size", "config"))
    kind = item.get("widget", old.get("widget"))
    require(kind in CATALOG["widgets"], "组件未注册，请查 catalog")
    require(not old or kind == old["widget"], "不可修改已有组件类型")
    data = {} if old else {"widget": kind}
    if not old or "size" in item:
        size = item.get("size", CATALOG["widgets"][kind][1])
        require(size in SIZES, "组件尺寸应为 small、medium 或 large")
        data["wSpan"], data["wRow"] = SIZES[size]
    if not old or "config" in item:
        config = item.get("config", {})
        prior = old.get("config")
        require(
            isinstance(config, dict) and (prior is None or isinstance(prior, dict)),
            "组件 config 需要对象",
        )
        data["config"] = {**(prior or {}), **config}
        if kind == "iframe":
            host = web_url(data["config"].get("url")).hostname
            allowed = (h.strip().lower().lstrip(".") for h in whitelist)
            require(
                any(h and (host == h or host.endswith("." + h)) for h in allowed),
                "嵌入地址不在实例 iframeWhitelist 中",
            )
    return diff(old, data)


class Ref(str):
    """Only planner-created values are references. Never interpolate user content."""


def resolve(value, ids):
    if isinstance(value, Ref):
        return ids[value]
    if isinstance(value, list):
        return [resolve(v, ids) for v in value]
    if isinstance(value, dict):
        return {resolve(k, ids): resolve(v, ids) for k, v in value.items()}
    return value


def grid(ws, gid):
    items = [
        i for i in ws["widgets"] + ws["icons"] if i["groupId"] == gid and i.get("widget") != "search"
    ]
    return [
        {
            "id": i["id"],
            "type": "widget" if "widget" in i else "icon",
            "x": i.get("gridX"),
            "y": i.get("gridY"),
        }
        for i in sorted(items, key=lambda i: i["sortOrder"])
    ]


def audience(g):
    if not g.get("pushed"):
        return None
    target = {"targetType": g["pushTargetType"], "pushAllowEdit": g["pushAllowEdit"]}
    if g["pushTargetType"] == "role":
        target["targetRole"] = g["pushTargetRole"]
    if g["pushTargetType"] == "user":
        target["targetUserId"] = g["pushTargetUserId"]
    return target


def user_by_id(users, uid):
    return one((u for u in users if u["id"] == uid), "用户")


class Plan:
    def __init__(self, spec, me, ws, users):
        fields(spec, ("groups", "roles", "style", "scene"))
        self.me, self.ws, self.users = me, ws, users
        self.calls, self.sharing, self.warnings = [], [], []
        self.group_ids, self.role_ids = [], []
        self.names = set()
        self.admin = me["role"] in ("admin", "superadmin")
        require(not ws["guest"] and me["role"] != "guest", "当前身份不可配置桌面")
        self.tweaks = ws["preferences"]["tweaks"]
        self.named_scene = isinstance(spec.get("scene"), dict)
        self.scene = self.select_scene(spec.get("scene", "active"))
        self.style = dict(self.scene["style"] if self.scene else self.tweaks)
        groups = spec.get("groups", [])
        require(isinstance(groups, list), "groups 需要数组")
        for group in groups:
            self.group(group)
        self.preferences(spec)
        self.calls.extend(self.sharing)
        roles = spec.get("roles", [])
        require(isinstance(roles, list), "roles 需要数组")
        for role in roles:
            self.role(role)

    def select_scene(self, selection):
        self.scene_key = None
        if selection == "base":
            return None
        if selection == "active":
            key = self.tweaks.get("activeScene")
            if not key:
                return None
            require(key.startswith("scene/") and key in self.tweaks, "当前场景无效，请重读偏好")
            self.scene_key = key
            return deepcopy(self.tweaks[key])
        fields(selection, ("name", "activate", "groupsFirst"))
        name = string(selection.get("name"), "场景 name")
        require(name != "默认桌面", "默认桌面请使用 scene=base")
        for key in ("activate", "groupsFirst"):
            require(type(selection.get(key, False)) is bool, f"{key} 需要布尔值")
        matches = [
            k
            for k, v in self.tweaks.items()
            if k.startswith("scene/") and isinstance(v, dict) and v.get("name") == name
        ]
        require(len(matches) <= 1, "场景名称不唯一，请改用偏好接口按键定位")
        if matches:
            self.scene_key = matches[0]
        else:
            # Bind the review and the write to the same key, even after renaming a scene.
            for n in range(len(self.tweaks) + 1):
                seed = f"navhub/{self.me['id']}/{name}/{n}"
                key = "scene/" + str(uuid.uuid5(uuid.NAMESPACE_URL, seed))
                if key not in self.tweaks:
                    self.scene_key = key
                    break
        return deepcopy(
            self.tweaks.get(self.scene_key, {"name": name, "groupIds": [], "style": {}, "layouts": {}})
        )

    def create(self, resource, data):
        ref = Ref(f"@new{len(self.calls) + 1}")
        self.calls.append(("POST", f"/api/{resource}", data, ref))
        return ref

    def group(self, g):
        fields(g, ("name", "id", "icon", "items", "front", "push"))
        start = len(self.calls)
        if "name" in g:
            name = string(g["name"], "分组 name")
            require(name not in self.names, "同名分组重复出现")
            self.names.add(name)
        if "id" in g:
            current = one((x for x in self.ws["groups"] if x["id"] == g["id"]), "分组")
            if "name" in g and name != current["name"]:
                require(all(x["name"] != name for x in self.ws["groups"]), "已有同名分组")
        else:
            name = string(g.get("name"), "分组 name")
            current = one((x for x in self.ws["groups"] if x["name"] == name), "分组", True)
            if current:
                require(
                    current["ownerId"] == self.me["id"]
                    and (
                        not current["pushed"]
                        or isinstance(g.get("push"), dict)
                        and {"pushAllowEdit": False, **g["push"]} == audience(current)
                    )
                    and not current["readOnly"],
                    "非本人私有分组须核对归属和受众并指定 ID",
                )
        data = {k: string(g[k], k) for k in ("icon", "name") if k in g}
        if current:
            gid = current["id"]
            if current.get("pushed") or current.get("ownerId") != self.me["id"]:
                self.warnings.append(
                    {"group": gid, "owner": current["ownerId"], "currentAudience": audience(current)}
                )
            if diff(current, data):
                require(not current["readOnly"], "目标分组只读，不能修改名称或图标")
                self.calls.append(("PATCH", f"/api/groups/{gid}", diff(current, data), None))
        else:
            gid = self.create("groups", data)
        require(gid not in self.group_ids, "重复分组")
        self.group_ids.append(gid)
        items = g.get("items", [])
        require(
            isinstance(items, list) and type(g.get("front", False)) is bool,
            "items 需要数组，front 需要布尔值",
        )
        selected, order = [], grid(self.ws, gid)
        seen = set()
        for item in items:
            require(isinstance(item, dict), "items 元素需要对象")
            if "id" not in item or "url" in item:
                key = ("widget", item["widget"]) if "widget" in item else url_key(item.get("url"))
                require(key not in seen, "重复组件或链接，请合并请求")
                seen.add(key)
            ident, kind = self.item(gid, item, current.get("readOnly", False))
            require(ident not in selected, "同一项重复出现，请合并请求")
            selected.append(ident)
            if kind != "search" and isinstance(ident, Ref):
                order.append({"id": ident, "type": kind, "x": None, "y": None})
        if self.scene is not None and (
            self.named_scene or "items" in g or not current or "push" not in g
        ):
            if gid not in self.scene["groupIds"]:
                self.scene["groupIds"].append(gid)
            saved = self.scene["layouts"].get(gid, [])
            if saved or g.get("front"):
                live = {i["id"] for i in order}
                prior = [i for i in saved if i["id"] in live]
                have = {i["id"] for i in prior}
                order = prior + [i for i in order if i["id"] not in have]
                self.scene["layouts"][gid] = first(order, selected) if g.get("front") else order
        elif g.get("front") and first(order, selected) != order:
            require(not current.get("readOnly"), "只读分组不能重排基础布局，可改用个人场景")
            self.calls.append(
                ("POST", f"/api/groups/{gid}/reorder-items", {"order": first(order, selected)}, None)
            )
        if "push" in g:
            before = len(self.sharing)
            self.push(gid, current, g["push"])
            if current.get("pushed") and len(self.sharing) > before and len(self.calls) > start:
                # Do not show new content to the old audience, or vice versa.
                raise Error("该组仍在推送，请先单独撤回并核验，再改内容和受众")

    def item(self, gid, item, read_only):
        require(isinstance(item, dict), "items 元素需要对象")
        icons = [i for i in self.ws["icons"] if i["groupId"] == gid]
        widgets = [w for w in self.ws["widgets"] if w["groupId"] == gid]
        if "id" in item:
            old = one((x for x in icons + widgets if x["id"] == item["id"]), "组内项目")
            if "url" in item:
                key = url_key(item["url"])
                require(
                    not any(same_link(i, key) for i in icons if i["id"] != old["id"])
                    and not any(same_link(c, key) for i in icons for c in i["folderItems"]),
                    "该链接已存在于同组或组内文件夹中",
                )
        elif "widget" in item:
            old = one((w for w in widgets if w["widget"] == item["widget"]), "组件", True)
        else:
            key = url_key(item.get("url"))
            require(
                not any(same_link(child, key) for i in icons for child in i["folderItems"]),
                "链接已在文件夹中，请按子项 ID 操作",
            )
            old = one((i for i in icons if same_link(i, key)), "图标", True)
        if "widget" in old or ("widget" in item and not old):
            kind = "search" if item.get("widget", old.get("widget")) == "search" else "widget"
            resource = "widgets"
            data = widget_values(item, old, self.ws["iframeWhitelist"])
        else:
            kind, resource = "icon", "icons"
            if old.get("isFolder"):
                fields(item, ("id", "name", "size"))
            data = icon_values(item, old)
        # A personal Dock pin or scene order doesn't mutate the shared resource.
        require(not data or not (read_only or old.get("readOnly")), "没有权限，分组或项目只读")
        if old:
            ident = old["id"]
            if data:
                self.calls.append(("PATCH", f"/api/{resource}/{ident}", data, None))
        else:
            ident = self.create(resource, {"groupId": gid, **data})
        if "pin" in item:
            require(
                type(item["pin"]) is bool and kind == "icon" and not old.get("isFolder"),
                "pin 仅支持网站，值为布尔值",
            )
            pins = list(self.style.get("dockIds", []))
            if item["pin"] and ident not in pins:
                require(len(pins) < 10, "Dock 已满，请明确要移除的固定项")
                pins.append(ident)
            if not item["pin"]:
                pins = [i for i in pins if i != ident]
            self.style["dockIds"] = pins
        return ident, kind

    def preferences(self, spec):
        style = spec.get("style", {})
        fields(style, (*STYLE_OPTIONS, *RANGES, *SWITCHES))
        for k, v in style.items():
            if k in STYLE_OPTIONS:
                require(v in STYLE_OPTIONS[k], f"不支持的外观值 {k}")
            elif k in RANGES:
                low, high = RANGES[k]
                require(type(v) in (float, int) and low <= v <= high, f"{k} 应在 {low} 至 {high} 之间")
            else:
                require(type(v) is bool, f"{k} 需要布尔值")
        self.style.update(style)
        if self.scene is not None:
            selection = spec.get("scene")
            self.scene["style"] = self.style
            desired = {self.scene_key: self.scene}
            if isinstance(selection, dict):
                if selection.get("activate"):
                    desired["activeScene"] = self.scene_key
                if selection.get("groupsFirst"):
                    gids = self.scene["groupIds"]
                    self.scene["groupIds"] = self.group_ids + [g for g in gids if g not in self.group_ids]
                require(self.scene["groupIds"], "新场景至少需要一个分组")
        else:
            desired = self.style
        delta = diff(self.tweaks, desired)
        self.pref_keys = list(delta)
        if delta:
            require(
                self.ws["preferences"].get("ownerId") == self.me["id"],
                "实例未提供匹配的偏好 ownerId，不能安全应用增量，请核对版本",
            )
            self.calls.append(
                ("PATCH", "/api/me/preferences", {"ownerId": self.me["id"], "tweakDelta": delta}, None)
            )

    def push(self, gid, current, target):
        require(self.admin, "推送分组需要管理员")
        path = f"/api/admin/groups/{gid}/push"
        if target is None:
            if current.get("pushed"):
                self.sharing.append(("DELETE", path, None, None))
            return
        fields(target, ("targetType", "targetRole", "targetUserId", "pushAllowEdit"))
        kind = target.get("targetType")
        require(kind in ("all", "role", "user"), "需要 targetType=all、role 或 user")
        require(
            ("targetRole" in target) == (kind == "role")
            and ("targetUserId" in target) == (kind == "user"),
            "请检查推送目标字段",
        )
        if kind == "role":
            require(target["targetRole"] in ROLES, "角色无效")
        if kind == "user":
            user_by_id(self.users, target["targetUserId"])
        target = {"pushAllowEdit": False, **target}
        require(type(target["pushAllowEdit"]) is bool, "pushAllowEdit 需要布尔值")
        if target != audience(current):
            if kind == "all" or target.get("targetRole") == "guest":
                self.warnings.append("推送后匿名访客可见整组内容")
            if target["pushAllowEdit"]:
                self.warnings.append("授权编辑可修改或删除共享内容")
            self.sharing.append(("POST", path, target, None))

    def role(self, change):
        fields(change, ("id", "role"))
        require(self.admin and change.get("role") in ROLES, "需要管理员身份和有效角色")
        u = user_by_id(self.users, change.get("id"))
        uid, old, new = u["id"], u["role"], change["role"]
        require(uid not in self.role_ids, "同一用户重复出现")
        self.role_ids.append(uid)
        if old == new:
            return
        require(uid != self.me["id"], "不允许更改当前登录账号的角色")
        require("superadmin" not in (old, new) or self.me["role"] == "superadmin", "超管权限变动仅限超管")
        self.warnings.append(
            {
                "user": u["username"],
                "from": old,
                "to": new,
                "effect": "目标将退出登录，原 API Key 将失效，管理员降级可能删除其公开状态页",
            }
        )
        self.calls.append(("PATCH", f"/api/admin/users/{uid}", {"role": new}, None))

    def snapshot(self):
        return {
            "ownerId": self.me["id"],
            "groups": [g for g in self.ws["groups"] if g["id"] in self.group_ids],
            "icons": [i for i in self.ws["icons"] if i["groupId"] in self.group_ids],
            "widgets": [w for w in self.ws["widgets"] if w["groupId"] in self.group_ids],
            "tweaks": {k: self.tweaks[k] for k in self.pref_keys if k in self.tweaks},
            "missingTweaks": [k for k in self.pref_keys if k not in self.tweaks],
            "roles": {u["id"]: u["role"] for u in self.users if u["id"] in self.role_ids},
        }

    def execute(self, api, log):
        ids = {}
        for method, path, body, ref in self.calls:
            path = "/".join(ids.get(part, part) for part in path.split("/"))
            result = api.request(method, path, resolve(body, ids))
            record = {"method": method, "path": path}
            if ref:
                ids[ref] = record["created"] = result["id"]
            log(record)
        return ids


def first(items, selected):
    rank = {ident: i for i, ident in enumerate(selected)}
    return sorted(items, key=lambda x: rank.get(x["id"], len(selected)))


def prepare(api, spec):
    ws = api.workspace()
    fields(spec, ("groups", "roles", "style", "scene"))
    require(isinstance(spec.get("groups", []), list), "groups 需要数组")
    need_users = spec.get("roles") or any(
        isinstance(g, dict) and isinstance(g.get("push"), dict) and g["push"].get("targetType") == "user"
        for g in spec.get("groups", [])
    )
    if need_users:
        require(api.me["role"] in ("admin", "superadmin"), "没有权限，仅管理员可管理用户和推送")
    users = api.get("/api/admin/users") if need_users else []
    plan = Plan(spec, api.me, ws, users)
    # Exclude changing login timestamps. Bind review to the site, account, input and state.
    state = [
        api.origin,
        api.me["id"],
        api.me["role"],
        spec,
        ws,
        plan.calls,
        [(u["id"], u["username"], u["role"]) for u in users],
    ]
    plan.fingerprint = hashlib.sha256(json.dumps(state, sort_keys=True).encode()).hexdigest()[:24]
    return plan
