import hashlib
import io
import json
import os
import re
import sys
import zipfile
from pathlib import Path

from PIL import Image, ImageOps


PROJECT = Path(__file__).resolve().parents[1]
ARCHIVE_DIR = Path(os.environ.get("ASSET_ARCHIVE_DIR", PROJECT.parent))
ASSETS = PROJECT / "public" / "assets"
DESIGN = ASSETS / "design"

WEB_MOCKUPS = {
    "遊戲攻略內文.jpg": ("game-guide-detail.jpg", "遊戲攻略內文"),
    "0506金探吉網頁設計素材-56.jpg": ("featured-games-mobile.jpg", "精選遊戲"),
    "精選遊戲_內文.jpg": ("featured-games-detail.jpg", "精選遊戲內文"),
    "遊戲攻略.jpg": ("game-guide.jpg", "遊戲攻略"),
    "操作說明_VIP.jpg": ("vip-guide.jpg", "VIP 說明"),
    "操作說明_建立捷徑.jpg": ("shortcut-guide.jpg", "建立捷徑"),
    "操作說明_介面說明.jpg": ("interface-guide.jpg", "介面說明"),
    "1首頁.jpg": ("website-home-reference.jpg", "網頁首頁設計"),
    "操作說明_儲值教學.jpg": ("topup-guide.jpg", "儲值教學"),
    "精選遊戲.jpg": ("featured-games.jpg", "精選遊戲頁"),
    "活動資訊.jpg": ("activity-list.jpg", "活動資訊"),
    "活動資訊內文.jpg": ("activity-detail.jpg", "活動資訊內文"),
}
COMPONENTS = {
    12: "LINE 即玩按鈕",
    13: "網頁版即玩按鈕",
    18: "返回活動按鈕",
    23: "星空背景",
    25: "金探吉網頁橫幅背景",
    26: "網頁遊玩按鈕",
    27: "點數儲值按鈕",
    28: "遊戲金幣與骰子",
    29: "金探吉遊戲金幣",
    30: "會員頭像圖示",
    31: "載入指示圖示",
    32: "LINE 社群圖示",
    33: "Facebook 社群圖示",
    34: "金探吉品牌字標",
    35: "登入／儲值按鈕",
    36: "網頁立即遊玩按鈕",
    59: "返回攻略按鈕",
}
CATEGORY_ART = {
    "遊戲介紹全部遊戲分類圖.png": "all-game-categories.png",
    "公道伯.png": "category-gongdaobo.png",
    "電子.png": "category-slots.png",
    "街機.png": "category-arcade.png",
    "棋牌.png": "category-cards.png",
    "網頁分頁icon-01.png": "web-category-01.png",
    "網頁分頁icon-02.png": "web-category-02.png",
    "網頁分頁icon-03.png": "web-category-03.png",
    "網頁分頁icon-04.png": "web-category-04.png",
    "網頁分頁小LOGO.png": "web-small-logo.png",
}
GAME_CATEGORIES = {
    "1公道伯": ("公道伯", "gongdaobo"),
    "2捕魚": ("捕魚", "fishing"),
    "3棋牌": ("棋牌", "cards"),
    "4街機": ("街機", "arcade"),
    "5電子": ("電子", "slots"),
}
# 設計稿頁面所需的排版素材：頁面標題字、VIP 等級徽章與表格、頁面背景與橫幅。
# 來源為「4金探吉/7金探吉頁面」中已切好的 APP／網頁共用素材。
PAGE_MATERIALS = [
    ("7金探吉頁面/文字素材/02.png", "title-featured-games.png", "精選遊戲標題字", "頁面標題字"),
    ("7金探吉頁面/文字素材/VIP等級.png", "title-vip.png", "VIP 等級標題字", "頁面標題字"),
    ("7金探吉頁面/文字素材/公道伯專區.png", "title-gongdaobo.png", "公道伯專區標題字", "頁面標題字"),
    ("7金探吉頁面/APP素材/VIP/0505APP所需素材-02.png", "vip-badge-1.png", "VIP 1 等級徽章", "VIP 等級素材"),
    ("7金探吉頁面/APP素材/VIP/0505APP所需素材-03.png", "vip-badge-2.png", "VIP 2 等級徽章", "VIP 等級素材"),
    ("7金探吉頁面/APP素材/VIP/0505APP所需素材-04.png", "vip-badge-3.png", "VIP 3 等級徽章", "VIP 等級素材"),
    ("7金探吉頁面/APP素材/VIP/0505APP所需素材-05.png", "vip-badge-4.png", "VIP 4 等級徽章", "VIP 等級素材"),
    ("7金探吉頁面/APP素材/VIP/0505APP所需素材-06.png", "vip-badge-5.png", "VIP 5 等級徽章", "VIP 等級素材"),
    ("7金探吉頁面/APP素材/VIP/0505APP所需素材-07.png", "vip-badge-6.png", "VVIP 特等級徽章", "VIP 等級素材"),
    ("7金探吉頁面/APP素材/VIP/0505APP所需素材-36.png", "vip-table.png", "VIP 等級門檻與福利總表", "VIP 等級素材"),
    ("7金探吉頁面/APP素材/背景/0505APP所需素材-08.png", "starfield.png", "星空背景", "頁面背景素材"),
    ("7金探吉頁面/APP素材/背景/0505APP所需素材-09.png", "starfield-gold.png", "金幣星空背景", "頁面背景素材"),
    ("7金探吉頁面/APP素材/背景/0505APP所需素材-47.png", "panel-navy.png", "深海藍面板素材", "頁面背景素材"),
    ("7金探吉頁面/APP素材/首頁/0505APP所需素材-11.png", "frame-tech.png", "科技藍外框", "頁面背景素材"),
    ("7金探吉頁面/APP素材/首頁/0505APP所需素材-26.png", "banner-gongdaobo.png", "公道伯全新改版橫幅", "頁面背景素材"),
    ("7金探吉頁面/APP素材/首頁/0505APP所需素材-19.png", "gift-box.png", "禮物盒圖示", "頁面背景素材"),
]


def member_name(info):
    try:
        return info.filename.encode("cp437").decode("utf-8")
    except UnicodeDecodeError:
        return info.filename


def save_image(data, destination, max_size, quality=78):
    image = Image.open(io.BytesIO(data))
    image.seek(0)
    image = ImageOps.exif_transpose(image)
    if image.width * image.height > 120_000_000:
        raise ValueError(f"Image is too large to process: {image.size}")
    image.thumbnail(max_size, Image.Resampling.LANCZOS)
    if destination.suffix.lower() in {".jpg", ".jpeg"}:
        if image.mode not in {"RGB", "L"}:
            image = image.convert("RGB")
        image.save(destination, "JPEG", quality=quality, optimize=True, progressive=True)
    else:
        if image.mode not in {"RGB", "RGBA", "L", "LA"}:
            image = image.convert("RGBA")
        image.save(destination, "PNG", optimize=True)


def import_brand_mark():
    archive_path = ARCHIVE_DIR / "3金探吉.zip"
    with zipfile.ZipFile(archive_path) as archive:
        for info in archive.infolist():
            if member_name(info).endswith("/6金探吉LOGO/金探吉logoICON-04.png"):
                save_image(archive.read(info), ASSETS / "kingtanji-brand.png", (900, 900))
                return
    raise FileNotFoundError(f"Brand logo not found in {archive_path}")


def import_web_designs():
    mockup_prefix = "4金探吉/8金探吉網頁設計/網頁所需素材/示意圖/"
    component_prefix = "4金探吉/8金探吉網頁設計/網頁所需素材/架構所需素材/"
    art_prefix = "4金探吉/8金探吉網頁設計/金探吉網頁遊戲使用素材/"
    archive_path = ARCHIVE_DIR / "4金探吉.zip"
    mockups = []
    mobile_screens = []
    components = []
    category_art = []

    with zipfile.ZipFile(archive_path) as archive:
        for info in archive.infolist():
            if info.is_dir() or "__MACOSX" in info.filename:
                continue
            name = member_name(info)
            basename = name.rsplit("/", 1)[-1]
            if name.startswith(mockup_prefix) and basename in WEB_MOCKUPS:
                filename, title = WEB_MOCKUPS[basename]
                save_image(archive.read(info), DESIGN / filename, (1120, 2600), 72)
                mockups.append({"title": title, "image": f"/assets/design/{filename}", "group": "網站設計稿"})
            elif (
                name.startswith("4金探吉/7金探吉頁面/")
                and name.count("/") == 2
                and re.match(r"(?:0411|0429)網頁設計-.*\.jpg$", basename)
            ):
                safe_name = re.sub(r"[^A-Za-z0-9-]+", "-", basename[:-4]).strip("-").lower()
                filename = f"mobile-{safe_name}.jpg"
                save_image(archive.read(info), DESIGN / filename, (780, 2400), 70)
                mobile_screens.append(
                    {
                        "title": f"行動版設計稿・{basename[:-4]}",
                        "image": f"/assets/design/{filename}",
                        "group": "行動版頁面設計",
                    }
                )
            elif name.startswith(component_prefix):
                match = re.search(r"素材-(\d+)\.png$", basename)
                if match and int(match.group(1)) in COMPONENTS:
                    number = int(match.group(1))
                    filename = f"component-{number}.png"
                    save_image(archive.read(info), DESIGN / filename, (1800, 1800))
                    components.append({"id": number, "title": COMPONENTS[number], "image": f"/assets/design/{filename}"})
            elif name.startswith(art_prefix) and basename in CATEGORY_ART:
                filename = CATEGORY_ART[basename]
                save_image(archive.read(info), ASSETS / filename, (1400, 1200))
                category_art.append(filename)

    if len(mockups) != len(WEB_MOCKUPS):
        raise FileNotFoundError(f"Some website mockups are missing: expected {len(WEB_MOCKUPS)}, found {len(mockups)}")
    component_references = [
        {
            "title": component["title"],
            "image": component["image"],
            "group": "網站介面元件",
        }
        for component in components
    ]
    category_references = [
        {
            "title": Path(filename).stem.replace("-", " "),
            "image": f"/assets/{filename}",
            "group": "遊戲分類與品牌圖示",
        }
        for filename in category_art
    ]
    references = mockups + mobile_screens + component_references + category_references
    print(
        f"Imported {len(mockups)} website compositions, {len(mobile_screens)} mobile page designs, "
        f"{len(components)} web components and {len(category_art)} category designs."
    )
    return references


def import_page_materials():
    archive_path = ARCHIVE_DIR / "4金探吉.zip"
    references = []
    with zipfile.ZipFile(archive_path) as archive:
        members = {member_name(info): info for info in archive.infolist()}
        for relative, filename, title, group in PAGE_MATERIALS:
            member = members.get(f"4金探吉/{relative}")
            if member is None:
                raise FileNotFoundError(f"Page material not found in {archive_path}: {relative}")
            save_image(archive.read(member), DESIGN / filename, (1400, 1400))
            references.append(
                {
                    "title": title,
                    "image": f"/assets/design/{filename}",
                    "group": group,
                }
            )
    print(f"Imported {len(references)} page layout materials.")
    return references


def import_promotions():
    archive_path = ARCHIVE_DIR / "3金探吉.zip"
    designs = []
    with zipfile.ZipFile(archive_path) as archive:
        for info in archive.infolist():
            if info.is_dir() or "__MACOSX" in info.filename:
                continue
            name = member_name(info)
            if "/5廣告用圖/" not in name or Path(name).suffix.lower() not in {".jpg", ".jpeg", ".png"}:
                continue
            filename = f"brand-promo-{len(designs) + 1:02d}{Path(name).suffix.lower()}"
            try:
                save_image(archive.read(info), ASSETS / "promo" / filename, (1200, 1400), 72)
            except (OSError, ValueError) as error:
                print(f"Skipping unreadable promotional graphic {name}: {error}", file=sys.stderr)
                continue
            designs.append(
                {"id": len(designs) + 1, "title": Path(name).stem, "image": f"/assets/promo/{filename}"}
            )
    (ASSETS / "promotion-designs.json").write_text(
        json.dumps(designs, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(f"Imported {len(designs)} brand promotional visuals.")


def import_game_catalog():
    archive_path = ARCHIVE_DIR / "9遊戲icon完成.zip"
    output = []
    seen = set()
    sequence = 0
    with zipfile.ZipFile(archive_path) as archive:
        for info in archive.infolist():
            if info.is_dir() or "__MACOSX" in info.filename:
                continue
            name = member_name(info)
            if "/遊戲分類ICON/" not in name or Path(name).suffix.lower() != ".png":
                continue
            relative = name.split("/遊戲分類ICON/", 1)[1]
            parts = relative.split("/")
            if len(parts) < 2:
                continue
            source_group = parts[0]
            if source_group in GAME_CATEGORIES:
                category, slug = GAME_CATEGORIES[source_group]
            elif source_group.startswith("新增"):
                category, slug = "新品", "new"
            else:
                continue
            data = archive.read(info)
            digest = hashlib.sha1(data).digest()
            if digest in seen:
                continue
            seen.add(digest)
            sequence += 1
            filename = f"{sequence:04d}.png"
            destination = ASSETS / "games" / slug / filename
            destination.parent.mkdir(parents=True, exist_ok=True)
            save_image(data, destination, (320, 320))
            stem = Path(parts[-1]).stem
            title = re.sub(r"[_-]+", " ", stem).strip() or f"{category} 遊戲 {sequence}"
            output.append(
                {
                    "id": f"icon-{sequence:04d}",
                    "name": title,
                    "category": category,
                    "image": f"/assets/games/{slug}/{filename}",
                    "sourceName": parts[-1],
                }
            )

    (ASSETS / "game-library.json").write_text(
        json.dumps(output, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(f"Imported {len(output)} unique game icons grouped by category.")


def main():
    for folder in (ASSETS, DESIGN, ASSETS / "promo", ASSETS / "games"):
        folder.mkdir(parents=True, exist_ok=True)
    import_brand_mark()
    references = import_web_designs() + import_page_materials()
    (ASSETS / "design-references.json").write_text(
        json.dumps(references, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    import_promotions()
    import_game_catalog()


if __name__ == "__main__":
    try:
        main()
    except (OSError, zipfile.BadZipFile, UnicodeError) as error:
        print(f"Unable to import supplied design assets: {error}", file=sys.stderr)
        sys.exit(1)
