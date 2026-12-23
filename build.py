#!/usr/bin/env python3
"""Сборка статических страниц сайта Минстроя Дагестана.

Исходники страниц лежат в src/pages/*.html (с YAML-подобным front matter),
общие блоки — в src/partials/. Результат сборки — HTML-файлы в корне проекта.
Запуск:  python3 build.py
"""
from __future__ import annotations

import re
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
PARTIALS = SRC / "partials"
PAGES = SRC / "pages"

NAV = [
    {"page": "home", "href": "index.html", "label": "Главная"},
    {
        "page": "about",
        "href": "about.html",
        "label": "О министерстве",
        "children": [
            ("about.html#mission", "Задачи и полномочия"),
            ("about.html#history", "История"),
            ("about.html#leadership", "Руководство"),
            ("about.html#structure", "Структура"),
            ("about.html#organizations", "Подведомственные организации"),
        ],
    },
    {
        "page": "activity",
        "href": "activity.html",
        "label": "Деятельность",
        "children": [
            ("activity.html#housing", "Жилищное строительство"),
            ("activity.html#utilities", "ЖКХ и чистая вода"),
            ("activity.html#resettlement", "Расселение аварийного жилья"),
            ("activity.html#urban", "Городская среда"),
            ("activity.html#capital-repair", "Капитальный ремонт МКД"),
            ("activity.html#architecture", "Архитектура и градостроительство"),
            ("activity.html#services", "Госуслуги и контроль"),
            ("activity.html#programs", "Программы и проекты"),
        ],
    },
    {"page": "news", "href": "news.html", "label": "Новости"},
    {
        "page": "documents",
        "href": "documents.html",
        "label": "Документы",
        "children": [
            ("documents.html?cat=npa", "Нормативные правовые акты"),
            ("documents.html?cat=projects", "Проекты правовых актов"),
            ("documents.html?cat=regulations", "Административные регламенты"),
            ("documents.html?cat=forms", "Формы и образцы документов"),
            ("documents.html?cat=opendata", "Открытые данные"),
            ("documents.html?cat=protocols", "Протоколы"),
        ],
    },
    {"page": "contacts", "href": "contacts.html", "label": "Контакты"},
]


def nav_desktop(active: str) -> str:
    items: list[str] = []
    for item in NAV:
        current = item["page"] == active
        cls = "site-nav__link is-active" if current else "site-nav__link"
        aria = ' aria-current="page"' if current else ""
        if item.get("children"):
            subs = "".join(
                f'<li><a href="{href}">{label}</a></li>' for href, label in item["children"]
            )
            items.append(
                f'<li class="site-nav__item has-dropdown">'
                f'<a class="{cls}" href="{item["href"]}"{aria}>{item["label"]}'
                f'<svg class="icon site-nav__chev" aria-hidden="true"><use href="#i-chevron-down"></use></svg></a>'
                f'<ul class="site-nav__sub">{subs}</ul></li>'
            )
        else:
            items.append(
                f'<li class="site-nav__item"><a class="{cls}" href="{item["href"]}"{aria}>{item["label"]}</a></li>'
            )
    return '<ul class="site-nav__list">' + "".join(items) + "</ul>"


def nav_mobile(active: str) -> str:
    items: list[str] = []
    for item in NAV:
        current = item["page"] == active
        cls = "mobile-nav__link is-active" if current else "mobile-nav__link"
        aria = ' aria-current="page"' if current else ""
        block = (
            f'<div class="mobile-nav__item">'
            f'<a class="{cls}" href="{item["href"]}"{aria}>{item["label"]}'
            f'<svg class="icon" aria-hidden="true"><use href="#i-arrow-right"></use></svg></a>'
        )
        if item.get("children"):
            subs = "".join(
                f'<li><a href="{href}">{label}</a></li>' for href, label in item["children"]
            )
            block += f'<ul class="mobile-nav__sub">{subs}</ul>'
        block += "</div>"
        items.append(block)
    return "".join(items)


def parse_page(raw: str) -> tuple[dict[str, str], str]:
    meta: dict[str, str] = {}
    body = raw
    if raw.startswith("---"):
        parts = raw.split("---", 2)
        if len(parts) != 3:
            raise ValueError("Некорректный front matter")
        _, front, body = parts
        for line in front.strip().splitlines():
            if not line.strip():
                continue
            key, _, value = line.partition(":")
            meta[key.strip()] = value.strip()
    return meta, body.strip()


def build() -> int:
    partials = {
        p.stem: p.read_text(encoding="utf-8") for p in sorted(PARTIALS.glob("*.html"))
    }
    if "base" not in partials:
        print("Не найден src/partials/base.html", file=sys.stderr)
        return 1

    base = partials.pop("base")
    year = str(date.today().year)
    pages = sorted(p for p in PAGES.glob("*.html") if not p.name.startswith("_"))
    if not pages:
        print("Нет страниц в src/pages", file=sys.stderr)
        return 1

    built: list[str] = []
    for page_file in pages:
        meta, body = parse_page(page_file.read_text(encoding="utf-8"))
        page_id = meta.get("page", page_file.stem)
        tokens: dict[str, str] = {
            "title": meta.get("title", "Минстрой Дагестана"),
            "description": meta.get("description", ""),
            "page": page_id,
            "content": body,
            "year": year,
            "nav_desktop": nav_desktop(page_id),
            "nav_mobile": nav_mobile(page_id),
        }
        tokens.update(partials)
        if "a11y" in partials:
            tokens["a11y_bar"] = partials["a11y"]

        out = base
        for _ in range(4):
            out = re.sub(
                r"\{\{(\w+)\}\}", lambda m: tokens.get(m.group(1), m.group(0)), out
            )
        leftover = re.findall(r"\{\{(\w+)\}\}", out)
        if leftover:
            print(f"{page_file.name}: не подставлены токены {leftover}", file=sys.stderr)
            return 1

        target = ROOT / (page_file.stem + ".html")
        target.write_text(out, encoding="utf-8")
        built.append(target.name)

    # Проверка внутренних ссылок на страницы и локальные ресурсы
    missing: list[str] = []
    for html_file in sorted(ROOT.glob("*.html")):
        text = html_file.read_text(encoding="utf-8")
        for href in re.findall(r'href="([^"#][^"]*)"', text):
            if href.startswith(("http://", "https://", "mailto:", "tel:")):
                continue
            path = href.split("#", 1)[0].split("?", 1)[0]
            if path and not (ROOT / path).exists():
                missing.append(f"{html_file.name}: {href}")
        for src in re.findall(r'src="([^"]+)"', text):
            if src.startswith(("http://", "https://", "data:")):
                continue
            if not (ROOT / src).exists():
                missing.append(f"{html_file.name}: {src}")
    if missing:
        print("Не найдены локальные файлы:", *sorted(set(missing)), sep="\n  ", file=sys.stderr)
        return 1

    print(f"Собрано страниц: {len(built)} — {', '.join(built)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(build())
