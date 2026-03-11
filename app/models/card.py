from dataclasses import dataclass
import random

SUITS = ["H", "D", "C", "S"]
SUIT_SYMBOLS = {"H": "\u2665", "D": "\u2666", "C": "\u2663", "S": "\u2660"}
RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]
RANK_VALUES = {
    "A": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7,
    "8": 8, "9": 9, "10": 10, "J": 10, "Q": 10, "K": 10,
}
RANK_ORDER = {r: i for i, r in enumerate(RANKS)}


@dataclass(frozen=True)
class Card:
    rank: str
    suit: str

    @property
    def card_id(self) -> str:
        return f"{self.rank}{self.suit}"

    @property
    def value(self) -> int:
        return RANK_VALUES[self.rank]

    @property
    def rank_index(self) -> int:
        return RANK_ORDER[self.rank]

    def to_dict(self) -> dict:
        return {"rank": self.rank, "suit": self.suit, "card_id": self.card_id}

    def __repr__(self) -> str:
        return self.card_id


def card_from_id(card_id: str) -> Card:
    if len(card_id) == 3:
        return Card(rank=card_id[:2], suit=card_id[2])
    return Card(rank=card_id[0], suit=card_id[1])


def create_deck() -> list[Card]:
    return [Card(rank=r, suit=s) for s in SUITS for r in RANKS]


def shuffled_deck() -> list[Card]:
    deck = create_deck()
    random.shuffle(deck)
    return deck
