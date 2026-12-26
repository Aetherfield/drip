# 猜数字，用 Python 写的。
# s 是这次提交：s.input、s.user、s.params、s.state、s.hongbao，也能写 s["input"]。
# tools 跟 JavaScript 那边一样：tools.random.int(1, 6)、tools.money.even(5)……
# 返回一个字典：add 加多少（整数，单位是分），settle 要不要结算，message 回他一句话。

meta = {"name": "猜数字 Python", "description": "猜 1 到最大值之间的整数，猜中的领一份", "points": True, "raise": True}

params = [
    {"key": "max", "label": "最大", "type": "integer", "min": 2, "max": 1000000, "default": 100},
    {"key": "answer", "label": "答案", "type": "integer", "min": 1, "max": 1000000, "revealAtEnd": True},
    {"key": "tries", "label": "每人最多猜几次", "type": "integer", "min": 1, "max": 100, "default": 5},
    {"key": "winners", "label": "几个人能领", "type": "integer", "min": 1, "max": 1000, "default": 5},
]

hongbao = {"prompt": "猜一个整数"}


def check(params, hongbao):
    if params.answer > params.max:
        return [{"key": "answer", "message": f"答案要在 1 到 {params.max} 之间"}]
    return []


def judge(s, tools):
    try:
        n = int(s.input)
    except ValueError:
        return {"message": "要写一个整数"}
    if n == s.params.answer:
        return {"add": tools.money.even(s.params.winners), "settle": True, "message": "猜中了！"}
    left = s.params.tries - s.user.attempts - 1
    hint = "大了" if n > s.params.answer else "小了"
    if left <= 0:
        return {"settle": True, "message": f"{hint}，次数用完了"}
    return {"message": f"{hint}，还能猜 {left} 次"}
