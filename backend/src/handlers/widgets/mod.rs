mod crud;
mod feeds;
mod hot;
mod weather;

pub(super) use crud::into_view as widget_view;
pub use crud::{create, delete, update};
pub use feeds::feed;
pub use hot::hot;
pub use weather::weather;
