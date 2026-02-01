mod auth {
  /// User data
  pub struct User {
    id: i32,
    name: String,
  }

  impl User {
    /// Save user
    pub fn save(&self) {}
  }

  pub trait Store {
    fn load(&self, id: i32) -> Option<User>;
  }
}

pub enum Status {
  Active,
  Disabled,
}

pub fn top_level() {}
