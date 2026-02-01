typedef struct User {
  int id;
  const char *name;
} User;

enum Status {
  StatusActive,
  StatusDisabled
};

int add(int a, int b) { return a + b; }
