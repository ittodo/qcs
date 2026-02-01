namespace examples {
  class User {
  public:
    int id;
    void save(int value) const;
  };

  struct Point {
    double x;
    double y;
  };
}

int add(int a, int b) { return a + b; }

void examples::User::save(int value) const {}
