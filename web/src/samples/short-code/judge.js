// 交代码：大家交的是程序，先跑一遍，打印对了就能领，后来的要比前面过了的都短。
// drip.takes 是 Drip 自己加的：submission.input 是整个程序，output 是它打印的东西，lang 是语言。
// 别的红包站没有这个，这份代码只能在 Drip 用。

export const drip = { takes: "code" };

export const meta = {
  name: "最短的代码",
  description: "打印对了就能领，每个都要比前面的短",
};

export const params = [
  { key: "want", label: "要打印的", hint: "行尾的空格不算", type: "textarea", maxLength: 2000, default: "Hello, Drip!" },
  { key: "winners", label: "几个人能领", hint: "奖池按这么多份平均分", type: "integer", min: 1, max: 100, default: 5 },
];

export const hongbao = { prompt: "写个程序，没有输入，直接打印" };

const tidy = (s) => s.replace(/[ \t\r]+$/gm, "").trimEnd();

export function judge(submission, tools) {
  const { input, output, params, state } = submission;
  if (tidy(output) !== tidy(params.want)) return { message: "打印的不对" };
  const size = new TextEncoder().encode(input).length;
  const best = state?.best ?? Infinity;
  if (size >= best) return { message: `${size} 字节，要少于 ${best}` };
  return {
    add: tools.money.even(params.winners),
    settle: true,
    message: `${size} 字节`,
    state: { best: size },
    view: { summary: `现在最短 ${size} 字节` },
    announce: `用了 ${size} 字节`,
  };
}
