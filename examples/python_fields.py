class User:
    name: str
    age = 0
    flags = ["active", "beta"]

    def __init__(self, name: str) -> None:
        self.name = name

    def greet(self) -> str:
        message = f"hi {self.name}"
        return message


class Config:
    DEBUG = True
    retries: int = 3

