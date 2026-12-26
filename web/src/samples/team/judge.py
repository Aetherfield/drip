# 拼团：交一次就开团，把自己的链接发出去。从链接进来的人交一次就算入团，人齐了每人一份。
# player.param 写什么，他分享的链接后面就带 ?p=什么；别人从那个链接进来，s.param 就是它。

meta = {"name": "拼团", "description": "开团，拉人，人齐了每人一份", "points": True, "raise": True}

params = [
    {"key": "size", "label": "几个人成团", "type": "integer", "min": 2, "max": 8, "default": 3},
    {"key": "teams", "label": "最多几个团能领", "type": "integer", "min": 1, "max": 100, "default": 3},
]

hongbao = {"prompt": "随便写点什么，开团或者入团"}


def judge(s, tools):
    me, size = str(s.user.id), s.params.size
    teams = s.state or {}  # 团长的编号: 团里有谁
    mine = next((k for k, who in teams.items() if me in who), None)
    if mine:
        return {"message": f"你在团里了，还差 {size - len(teams[mine])} 人。把链接发出去"}
    # 链接谁都能改，只当线索：那个团真的在才算。
    lead = s.param if s.param in teams else me
    teams.setdefault(lead, []).append(me)
    who = teams[lead]
    if len(who) < size:
        return {"state": teams, "player": {"param": lead}, "message": f"{'开团了' if lead == me else '入团了'}，还差 {size - len(who)} 人。把链接发出去"}
    # 人齐了：都结算，这个团就没了。
    del teams[lead]
    share = tools.money.even(s.params.teams * size)
    return {
        "add": share, "settle": True, "state": teams, "message": "人齐了！",
        "others": [{"id": int(k), "add": share, "settle": True, "message": "人齐了！"} for k in who if k != me],
        "announce": f"凑齐了一个 {size} 人团",
    }
