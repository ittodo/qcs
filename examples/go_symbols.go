package examples

// User represents a person.
type User struct {
  ID   int
  Name string
}

// Service runs tasks.
type Service interface {
  Run(ctx Context) error
}

// Save persists a user.
func (u *User) Save(id int) error {
  return nil
}

func DoThing() {}
