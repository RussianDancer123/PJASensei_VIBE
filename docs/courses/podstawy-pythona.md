# Podstawy Pythona

Ten wykład prowadzi przez pierwsze kroki w Pythonie: od zmiennych, przez pętle i funkcje, aż po
krótkie ćwiczenie na koniec. Każdy przykład możesz od razu uruchomić w interpreterze.

> Uwaga: w Pythonie **wcięcia mają znaczenie**. Blok kodu (np. ciało pętli) wyznaczają cztery spacje,
> a nie nawiasy klamrowe.

## Zmienne i typy

Zmienna to nazwa, pod którą zapisujesz wartość. Nie deklarujesz typu: Python sam go rozpoznaje.

```python
imie = "Ala"        # str: tekst
wiek = 20           # int: liczba całkowita
wzrost = 1.68       # float: liczba zmiennoprzecinkowa
student = True      # bool: prawda albo fałsz

print(type(wiek))   # <class 'int'>
```

Najczęstsze typy:

- `int`: liczby całkowite, np. `42`
- `float`: liczby z częścią ułamkową, np. `3.14`
- `str`: tekst w cudzysłowie, np. `"Python"`
- `bool`: `True` albo `False`

Typ można zmienić funkcją o tej samej nazwie, np. `int("7")` daje liczbę `7`.

## Wejście i wyjście

Funkcja `print()` wypisuje tekst, a `input()` wczytuje go od użytkownika. `input()` **zawsze**
zwraca tekst, więc liczbę trzeba zamienić samodzielnie.

```python
imie = input("Jak masz na imię? ")
rok = int(input("W którym roku się urodziłeś? "))

print(f"Cześć, {imie}! W 2026 roku skończysz {2026 - rok} lat.")
```

Napis zaczynający się od `f` to tzw. f-string: wyrażenia w `{}` są w nim zastępowane wartościami.

## Instrukcje warunkowe

`if`, `elif` i `else` wybierają, który kod się wykona.

```python
punkty = int(input("Ile masz punktów? "))

if punkty >= 90:
    ocena = 5
elif punkty >= 75:
    ocena = 4
elif punkty >= 50:
    ocena = 3
else:
    ocena = 2

print("Ocena:", ocena)
```

Porównania: `==`, `!=`, `<`, `<=`, `>`, `>=`. Warunki łączysz słowami `and`, `or` i `not`.

## Pętle

Pętla `for` przechodzi po kolejnych elementach, a `range(n)` daje liczby od `0` do `n - 1`.

```python
for i in range(1, 6):
    print(i, "do kwadratu to", i ** 2)
```

Pętla `while` działa, dopóki warunek jest prawdziwy:

```python
haslo = ""
while haslo != "python":
    haslo = input("Podaj hasło: ")
print("Witaj!")
```

`break` kończy pętlę od razu, a `continue` przechodzi do następnego obrotu.

## Listy i słowniki

Lista przechowuje wartości w kolejności, słownik przypisuje wartości do kluczy.

```python
owoce = ["jabłko", "gruszka", "śliwka"]
owoce.append("wiśnia")
print(owoce[0])         # jabłko
print(len(owoce))       # 4

oceny = {"Ala": 5, "Ola": 4}
oceny["Jan"] = 3
for imie, ocena in oceny.items():
    print(f"{imie}: {ocena}")
```

1. Indeksy list zaczynają się od `0`.
2. Ujemny indeks liczy od końca: `owoce[-1]` to ostatni element.
3. Klucz słownika musi być niezmienny, np. tekst albo liczba.

## Funkcje

Funkcja to nazwany kawałek kodu, który możesz wywołać wiele razy. Definiujesz ją słowem `def`.

```python
def srednia(liczby):
    """Zwraca średnią arytmetyczną listy liczb."""
    if not liczby:
        return 0
    return sum(liczby) / len(liczby)


print(srednia([3, 4, 5]))   # 4.0
```

Więcej o funkcjach wbudowanych znajdziesz w
[dokumentacji Pythona](https://docs.python.org/3/library/functions.html).

## Ćwiczenie

Napisz program, który:

1. wczytuje od użytkownika liczby, aż ten wpisze `koniec`,
2. zapisuje je na liście,
3. na końcu wypisuje najmniejszą, największą i średnią (użyj funkcji `srednia` z tego wykładu).

> Wskazówka: sprawdź, czy lista nie jest pusta, zanim policzysz minimum, bo `min([])` kończy się błędem.
