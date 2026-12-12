use super::{conflict, DropRequest, Kind, LayoutResponse};
use crate::{
    error::{AppError, AppResult},
    handlers::{icons::icon_view, widgets::widget_view},
    models::{FolderItem, FolderItemView, Icon, IconUpdate, Widget},
};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use uuid::Uuid;

impl FolderItem {
    fn from_icon(icon: Icon, folder: Uuid) -> Self {
        Self {
            id: icon.id,
            folder_icon_id: folder,
            name: icon.name,
            letter: icon.letter,
            color: icon.color,
            url: icon.url,
            image_url: icon.image_url,
            image_style: icon.image_style,
            image_radius: icon.image_radius,
            sort_order: icon.sort_order,
            sub: icon.sub,
            title: icon.title,
            cta: icon.cta,
            size: icon.size,
            font_size: icon.font_size,
            text_align: icon.text_align,
            iframe_preview: icon.iframe_preview,
            created_at: icon.created_at,
        }
    }

    fn into_icon(self, group_id: Uuid) -> Icon {
        Icon {
            id: self.id,
            group_id,
            name: self.name,
            url: self.url,
            sub: self.sub,
            title: self.title,
            cta: self.cta,
            size: self.size,
            letter: self.letter,
            color: self.color,
            image_url: self.image_url,
            image_style: self.image_style,
            image_radius: self.image_radius,
            is_folder: false,
            iframe_preview: self.iframe_preview,
            sort_order: self.sort_order,
            grid_x: None,
            grid_y: None,
            font_size: self.font_size,
            text_align: self.text_align,
            created_at: self.created_at,
            updated_at: self.created_at,
        }
    }
}

#[derive(Default, Clone, Serialize)]
pub(super) struct Board {
    pub icons: BTreeMap<Uuid, Icon>,
    pub widgets: BTreeMap<Uuid, Widget>,
    pub children: BTreeMap<Uuid, FolderItem>,
}

impl Board {
    fn require_icon(&self, group: Uuid, id: Uuid) -> AppResult<&Icon> {
        self.icons
            .get(&id)
            .filter(|i| i.group_id == group)
            .ok_or_else(conflict)
    }

    // Mirrors the stable, widgets-first tie break in useNavDnd.
    fn grid(&self, group: Uuid) -> Vec<Uuid> {
        let mut keys: Vec<_> = self
            .widgets
            .values()
            .filter(|w| w.group_id == group && w.widget_type != "search")
            .map(|w| (w.sort_order, false, w.created_at, w.id))
            .chain(
                self.icons
                    .values()
                    .filter(|i| i.group_id == group)
                    .map(|i| (i.sort_order, true, i.created_at, i.id)),
            )
            .collect();
        keys.sort_unstable();
        keys.into_iter().map(|k| k.3).collect()
    }

    fn set_grid(&mut self, group: Uuid, order: &[Uuid]) -> AppResult<()> {
        for (pos, id) in order.iter().enumerate() {
            if let Some(icon) = self.icons.get_mut(id) {
                icon.group_id = group;
                icon.sort_order = pos as i32;
                icon.grid_x = None;
                icon.grid_y = None;
            } else {
                let w = self.widgets.get_mut(id).ok_or_else(conflict)?;
                w.group_id = group;
                w.sort_order = pos as i32;
                w.grid_x = None;
                w.grid_y = None;
            }
        }
        Ok(())
    }

    fn members(&self, folder: Uuid) -> Vec<Uuid> {
        let mut entries: Vec<_> = self
            .children
            .values()
            .filter(|i| i.folder_icon_id == folder)
            .map(|i| (i.sort_order, i.id))
            .collect();
        entries.sort_unstable();
        entries.into_iter().map(|(_, id)| id).collect()
    }

    // Legacy icon-only reorders must leave the widget slots in place.
    pub fn reorder_icons(&mut self, group: Uuid, ids: &[Uuid]) -> AppResult<()> {
        let mut grid = self.grid(group);
        let mut order = ids.iter();
        if ids.iter().collect::<BTreeSet<_>>().len() != ids.len() {
            return Err(conflict());
        }
        for id in &mut grid {
            if self.icons.contains_key(id) {
                *id = *order.next().ok_or_else(conflict)?;
                self.require_icon(group, *id)?;
            }
        }
        if order.next().is_some() {
            return Err(conflict());
        }
        self.set_grid(group, &grid)
    }

    pub fn reorder_children(&mut self, group: Uuid, folder: Uuid, ids: &[Uuid]) -> AppResult<()> {
        if !self.require_icon(group, folder)?.is_folder
            || self.members(folder).len() != ids.len()
            || ids.iter().collect::<BTreeSet<_>>().len() != ids.len()
        {
            return Err(conflict());
        }
        for (pos, id) in ids.iter().enumerate() {
            let item = self
                .children
                .get_mut(id)
                .filter(|c| c.folder_icon_id == folder)
                .ok_or_else(conflict)?;
            item.sort_order = pos as i32;
        }
        Ok(())
    }

    pub fn take_child(
        &mut self,
        group: Uuid,
        folder: Uuid,
        id: Uuid,
        collapse: bool,
    ) -> AppResult<FolderItem> {
        let parent = self.require_icon(group, folder)?;
        if !parent.is_folder {
            return Err(conflict());
        }
        let pos = parent.sort_order;
        let item = self
            .children
            .remove(&id)
            .filter(|c| c.folder_icon_id == folder)
            .ok_or_else(conflict)?;
        let rest = self.members(folder);
        if collapse && rest.is_empty() {
            self.icons.remove(&folder);
        } else if collapse && rest.len() == 1 {
            let mut icon = self
                .children
                .remove(&rest[0])
                .ok_or_else(conflict)?
                .into_icon(group);
            icon.id = folder;
            icon.sort_order = pos;
            self.icons.insert(folder, icon);
        } else {
            self.reorder_children(group, folder, &rest)?;
        }
        Ok(item)
    }

    pub fn edit_child(
        &mut self,
        group: Uuid,
        folder: Uuid,
        id: Uuid,
        patch: IconUpdate,
    ) -> AppResult<()> {
        if !self.require_icon(group, folder)?.is_folder
            || patch.group_id.is_some_and(|g| g != group)
        {
            return Err(conflict());
        }
        let c = self
            .children
            .get_mut(&id)
            .filter(|c| c.folder_icon_id == folder)
            .ok_or_else(conflict)?;
        if let Some(name) = patch.name {
            c.name = name;
        }
        if let Some(color) = patch.color {
            c.color = color;
        }
        if let Some(style) = patch.image_style {
            c.image_style = style;
        }
        if let Some(radius) = patch.image_radius {
            c.image_radius = radius;
        }
        if let Some(size) = patch.size {
            c.size = size;
        }
        if let Some(font) = patch.font_size {
            c.font_size = font;
        }
        if let Some(align) = patch.text_align {
            c.text_align = align;
        }
        if let Some(preview) = patch.iframe_preview {
            c.iframe_preview = preview;
        }
        if let Some(value) = patch.url {
            c.url = value;
        }
        if let Some(value) = patch.letter {
            c.letter = value;
        }
        if let Some(value) = patch.image_url {
            crate::handlers::starter::validate_image(value.as_deref())?;
            c.image_url = value;
        }
        if let Some(value) = patch.sub {
            c.sub = value;
        }
        if let Some(value) = patch.title {
            c.title = value;
        }
        if let Some(value) = patch.cta {
            c.cta = value;
        }
        Ok(())
    }

    fn dissolve(&mut self, group: Uuid, id: Uuid) -> AppResult<()> {
        if !self.require_icon(group, id)?.is_folder {
            return Err(conflict());
        }
        let mut order = self.grid(group);
        let at = order
            .iter()
            .position(|&key| key == id)
            .ok_or_else(conflict)?;
        let members = self.members(id);
        if members.is_empty() {
            return Err(AppError::BadRequest("empty folder".into()));
        }
        for member in &members {
            let icon = self
                .children
                .remove(member)
                .ok_or_else(conflict)?
                .into_icon(group);
            if self.icons.insert(*member, icon).is_some() {
                return Err(conflict());
            }
        }
        self.icons.remove(&id);
        order.splice(at..=at, members);
        self.set_grid(group, &order)
    }

    fn merge(
        &mut self,
        source: Uuid,
        target: Uuid,
        group: Uuid,
        index: Option<usize>,
    ) -> AppResult<()> {
        let icon = self.icons.remove(&source).ok_or_else(conflict)?;
        let mut dst = self.members(target);
        let target_icon = self
            .icons
            .get_mut(&target)
            .filter(|i| i.group_id == group)
            .ok_or_else(conflict)?;
        let at = if target_icon.is_folder {
            index.unwrap_or(dst.len()).min(dst.len())
        } else {
            // The grid icon keeps its identity. Its link becomes the first child.
            let mut link = target_icon.clone();
            link.id = Uuid::new_v4();
            dst.insert(0, link.id);
            self.children
                .insert(link.id, FolderItem::from_icon(link, target));
            target_icon.name = "新建文件夹".into();
            target_icon.is_folder = true;
            target_icon.size = "sq".into();
            target_icon.url = None;
            target_icon.image_url = None;
            target_icon.sub = None;
            target_icon.title = None;
            target_icon.cta = None;
            target_icon.letter = None;
            target_icon.iframe_preview = false;
            // A long hover opens the draft folder and can place the source first.
            index.unwrap_or(dst.len()).min(dst.len())
        };

        if icon.is_folder {
            let members = self.members(source);
            if members.is_empty() {
                return Err(AppError::BadRequest("empty folder".into()));
            }
            for id in &members {
                self.children
                    .get_mut(id)
                    .ok_or_else(conflict)?
                    .folder_icon_id = target;
            }
            dst.splice(at..at, members);
        } else {
            if self
                .children
                .insert(source, FolderItem::from_icon(icon, target))
                .is_some()
            {
                return Err(conflict());
            }
            dst.insert(at, source);
        }
        self.reorder_children(group, target, &dst)
    }

    // Preserve the old partial-order API, including grid coordinates.
    pub fn reorder_grid(
        &mut self,
        group: Uuid,
        body: crate::models::GroupItemsReorderRequest,
    ) -> AppResult<()> {
        let invalid = || AppError::BadRequest("invalid reorder payload".into());
        let mut seen = BTreeSet::new();
        if body.order.is_empty() {
            return Err(invalid());
        }
        for (index, item) in body.order.into_iter().enumerate() {
            if !seen.insert(item.id) {
                return Err(invalid());
            }
            let (order, x, y) = match item.r#type.as_str() {
                "icon" => {
                    let i = self
                        .icons
                        .get_mut(&item.id)
                        .filter(|i| i.group_id == group)
                        .ok_or_else(invalid)?;
                    (&mut i.sort_order, &mut i.grid_x, &mut i.grid_y)
                }
                "widget" => {
                    let w = self
                        .widgets
                        .get_mut(&item.id)
                        .filter(|w| w.group_id == group)
                        .ok_or_else(invalid)?;
                    (&mut w.sort_order, &mut w.grid_x, &mut w.grid_y)
                }
                _ => return Err(invalid()),
            };
            (*order, *x, *y) = (index as i32, item.x, item.y);
        }
        Ok(())
    }

    pub fn batch(&mut self, req: super::BatchRequest) -> AppResult<()> {
        let from = req.source_group_id;
        let to = req.target_group_id;
        let selected: BTreeSet<_> = req.ids.iter().copied().collect();
        if !(1..=100).contains(&selected.len())
            || selected.len() != req.ids.len()
            || req.merge != (from == to)
            || (req.merge && selected.len() < 2)
        {
            return Err(AppError::BadRequest("invalid batch".into()));
        }
        for id in &selected {
            self.require_icon(from, *id)?;
        }
        let ordered = self
            .grid(from)
            .into_iter()
            .filter(|id| selected.contains(id))
            .collect::<Vec<_>>();
        if req.merge {
            let target = ordered[0];
            for id in ordered.into_iter().skip(1) {
                self.merge(id, target, from, None)?;
            }
        } else {
            let mut dst = self.grid(to);
            dst.extend(ordered);
            self.set_grid(to, &dst)?;
        }
        self.set_grid(from, &self.grid(from))
    }

    pub fn apply(&mut self, req: DropRequest, collapse: bool) -> AppResult<()> {
        let DropRequest {
            kind,
            id,
            source_group_id: from,
            target_group_id: to,
            source_folder_id,
            target_id,
            index,
        } = req;
        if (kind == Kind::FolderItem) != source_folder_id.is_some() || target_id == Some(id) {
            return Err(AppError::BadRequest("invalid drop source".into()));
        }
        match kind {
            Kind::Dissolve => {
                if from != to || target_id.is_some() {
                    return Err(conflict());
                }
                return self.dissolve(from, id);
            }
            Kind::Widget => {
                if target_id.is_some()
                    || !self
                        .widgets
                        .get(&id)
                        .is_some_and(|w| w.group_id == from && w.widget_type != "search")
                {
                    return Err(conflict());
                }
            }
            Kind::Icon => {
                self.require_icon(from, id)?;
            }
            Kind::FolderItem => {
                let folder = source_folder_id.ok_or_else(conflict)?;
                let item =
                    self.take_child(from, folder, id, collapse && target_id != Some(folder))?;
                if self.icons.insert(id, item.into_icon(from)).is_some() {
                    return Err(conflict());
                }
            }
        }
        if let Some(target) = target_id {
            self.merge(id, target, to, index)?;
            // The target stays in place. Only the source group's grid can have gaps.
            return self.set_grid(from, &self.grid(from));
        }
        let mut order = self.grid(to);
        order.retain(|&key| key != id);
        order.insert(index.unwrap_or(order.len()).min(order.len()), id);
        self.set_grid(to, &order)?;
        if from != to {
            self.set_grid(from, &self.grid(from))?;
        }
        Ok(())
    }

    pub fn response(self, group_ids: Vec<Uuid>, undo_id: Option<Uuid>) -> LayoutResponse {
        let mut children: BTreeMap<Uuid, Vec<FolderItemView>> = BTreeMap::new();
        for c in self.children.into_values() {
            children.entry(c.folder_icon_id).or_default().push(c.into());
        }
        let mut icons: Vec<_> = self.icons.into_values().collect();
        let mut widgets: Vec<_> = self.widgets.into_values().collect();
        icons.sort_by_key(|i| (i.sort_order, i.created_at, i.id));
        widgets.sort_by_key(|w| (w.sort_order, w.created_at, w.id));
        LayoutResponse {
            group_ids,
            undo_id,
            icons: icons
                .into_iter()
                .map(|i| {
                    let mut items = children.remove(&i.id).unwrap_or_default();
                    items.sort_by_key(|c| (c.sort_order, c.id));
                    icon_view(i, items, false)
                })
                .collect(),
            widgets: widgets.into_iter().map(|w| widget_view(w, false)).collect(),
        }
    }
}
