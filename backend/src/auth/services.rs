//! Recomputed from the same DB row as the role on every authenticated request.
use crate::{
    error::{AppError, AppResult},
    models::Role,
    service_probe::Config,
};
use axum::{extract::Request, middleware::Next, response::Response, Extension};
use uuid::Uuid;

#[derive(Clone, Copy)]
pub struct Access {
    pub center: bool,
    pub publishing: bool,
}

impl Config {
    pub(crate) fn publishing_enabled(&self) -> bool {
        self.allowed_user_ids.is_none()
    }

    pub(crate) fn access(&self, id: Uuid, role: Role, has_sso: bool) -> Access {
        let center = match role {
            Role::Guest => false,
            Role::Superadmin | Role::Admin => true,
            Role::User => match self.allowed_user_ids.as_ref() {
                None => true,
                Some(ids) => has_sso && ids.contains(&id),
            },
        };
        Access {
            center,
            publishing: role.at_least_admin() && self.publishing_enabled(),
        }
    }
}

pub async fn require_member(
    Extension(access): Extension<Access>,
    req: Request,
    next: Next,
) -> AppResult<Response> {
    if !access.center {
        return Err(AppError::Forbidden("service_center_disabled"));
    }
    Ok(next.run(req).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn omitted_list_preserves_authenticated_access_and_admin_publication() {
        let cfg = Config::default();
        let id = Uuid::new_v4();
        assert!(!cfg.access(id, Role::Guest, true).center);
        assert!(cfg.access(id, Role::User, false).center);
        assert!(!cfg.access(id, Role::User, true).publishing);
        assert!(cfg.access(id, Role::Admin, false).publishing);
    }

    #[test]
    fn configured_list_requires_membership_and_sso_and_disables_publication() {
        let id = Uuid::new_v4();
        let cfg: Config =
            serde_json::from_value(serde_json::json!({"allowed_user_ids":[id]})).unwrap();
        assert!(cfg.access(id, Role::User, true).center);
        assert!(!cfg.access(id, Role::User, false).center);
        assert!(!cfg.access(id, Role::Guest, true).center);
        assert!(!cfg.access(Uuid::new_v4(), Role::User, true).center);
        let empty: Config =
            serde_json::from_value(serde_json::json!({"allowed_user_ids":[]})).unwrap();
        assert!(!empty.access(id, Role::User, true).center);
        for config in [cfg, empty] {
            for role in [Role::Admin, Role::Superadmin] {
                let a = config.access(Uuid::new_v4(), role, false);
                assert!(a.center);
                assert!(!a.publishing);
            }
        }
    }
}
