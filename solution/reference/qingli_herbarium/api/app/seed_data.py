"""虚构的青栎标本馆合成数据生成器（480 条标本、2 个演示身份）。

所有科属、种加词、采集人、采集地均为原创虚构，不对应真实标本、真实馆藏编号或真实地点坐标。
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

SEED = 22408
DEFAULT_COUNT = 480

DEMO_USERS = [
    {"id": 1, "name": "沈知遥", "role": "reviewer", "apiKey": "ql-reviewer-demo"},
    {"id": 2, "name": "陆青禾", "role": "assistant", "apiKey": "ql-assistant-demo"},
]

FAMILIES = ["壳斗科", "桦木科", "杨柳科", "蔷薇科", "杜鹃花科", "松科", "槭树科", "樟科"]

GENUS_BY_FAMILY = {
    "壳斗科": ["Qinglia", "Nebuliquercus", "Saxiquercus"],
    "桦木科": ["Chartabula", "Rivibetula", "Nivibetula"],
    "杨柳科": ["Fluvisalix", "Montipopulus"],
    "蔷薇科": ["Montirosea", "Nebuloprunus", "Saxispiraea"],
    "杜鹃花科": ["Nimborhodon", "Lithorhodon"],
    "松科": ["Nebulopinus", "Lithopinus", "Auropinus"],
    "槭树科": ["Aceropsis", "Vesperacer"],
    "樟科": ["Nebulolaurus", "Rivicinnamomum"],
}

EPITHETS = [
    "qingliensis", "lumenii", "nebulosa", "chartacea", "rivularis", "montana",
    "nimbosa", "lithophila", "aurora", "vespera", "prima", "serena",
    "mirabilis", "pallida", "monticola", "sylvatica", "albiflora", "tenuis",
    "robusta", "gracilis", "odorata", "lucida", "densifolia", "pauciflora",
]

COLLECTORS = [
    "沈知遥", "陆青禾", "顾星野", "白露生", "江栖迟", "温以宁", "许望舒", "宋听澜",
    "叶南乔", "周砚秋", "林见鹿", "苏折梅", "何清嘉", "秦朝雨", "方知夏", "谢临川",
    "唐未央", "苏映雪", "贺兰舟", "孟秋白", "裴照野", "卫长川", "姜屿声", "阮归鸿",
]

LOCALITY_BASE = [
    "青栎岭北坡雾线样地三号",
    "雾杉坳东麓溪谷台地",
    "望舒桥西侧纸桦林缘",
    "南乔沟上游砾石滩",
    "听澜坪旧防火道旁",
    "折梅崖半山腰缓坡",
    "临川谷口潮湿岩缝带",
    "未央岭背阴面苔藓甸",
    "映雪坪风口矮林外缘",
    "归鸿坳废弃林班九号",
    "栖迟岭石阶古道北侧",
    "望舒坡林窗西南角",
]

LONG_TAIL = (
    "（沿溪谷上游第二级台地，苔藓层厚约五厘米，坡向东北，郁闭度零点七，"
    "土层为花岗岩风化砂壤，附近有倒木与可辨水声的汇水沟，样方东缘与防火道相接，"
    "需在雨季前完成复测并补拍叶背与果实细部）"
)

TAXON_STATUS = {"pending": 1, "draft": 2, "approved": 3}
BASE_UPDATED = datetime(2026, 9, 1, 8, 0, 0, tzinfo=timezone.utc)


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def generate_specimens(count: int = DEFAULT_COUNT) -> list[dict]:
    rows: list[dict] = []
    for idx in range(count):
        family = FAMILIES[(idx + idx // len(FAMILIES)) % len(FAMILIES)]
        genera = GENUS_BY_FAMILY[family]
        genus = genera[(idx // len(FAMILIES)) % len(genera)]
        species = EPITHETS[(idx * 7 + idx // len(FAMILIES) * 3) % len(EPITHETS)]
        collector = COLLECTORS[(idx * 5 + 3) % len(COLLECTORS)]
        locality = LOCALITY_BASE[idx % len(LOCALITY_BASE)]
        locality += f" · 样方 {idx % 17 + 1:02d} 号"
        if idx % 37 == 1:
            locality += LONG_TAIL
        collected = date(2024, 3, 1) + timedelta(days=(idx * 11) % 900)
        slot = idx % 8
        status = "pending" if slot < 5 else ("draft" if slot < 7 else "approved")
        updated = BASE_UPDATED + timedelta(hours=idx * 5)
        updated_by = "系统导入" if status == "pending" else "沈知遥"
        approved_at = _iso(updated) if status == "approved" else None
        approved_by = "沈知遥" if status == "approved" else None
        rows.append(
            {
                "id": idx + 1,
                "accessionNo": f"QL-{idx + 1:04d}",
                "family": family,
                "genus": genus,
                "species": species,
                "collector": collector,
                "locality": locality,
                "collectionDate": collected.isoformat(),
                "status": status,
                "version": TAXON_STATUS[status],
                "updatedAt": _iso(updated),
                "updatedBy": updated_by,
                "approvedAt": approved_at,
                "approvedBy": approved_by,
            }
        )
    return rows


def generate_seed(count: int = DEFAULT_COUNT) -> dict:
    return {"users": [dict(u) for u in DEMO_USERS], "specimens": generate_specimens(count)}
