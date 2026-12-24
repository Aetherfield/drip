// Chinese → English. A test checks that every t('…') in the pages is here and keeps its {0} {1}. What follows ## only tells two uses apart.
export const en: Record<string, string> = {
  // App
  'Drip 红包': 'Drip red packets', '广场 · Drip': 'Square · Drip', '发红包 · Drip': 'Send · Drip', '雨额 · Drip': 'Drops · Drip',
  'LDC 商户 · Drip': 'LDC merchant · Drip', '接入 · Drip': 'Connect · Drip', '管理后台 · Drip': 'Admin · Drip', '付款 · Drip': 'Pay · Drip',
  'Drip 首页': 'Drip home', '，有争议要看': ', a dispute needs you', '雨额 {0}{1}': 'Drops {0}{1}', '在 Drip 打开': 'Open in Drip',
  '用 LINUX DO 登录': 'Log in with LINUX DO', '回首页': 'Go home', '雨额': 'Drops',

  // 转入 / 转出
  '最少 {0}': 'At least {0}', '雨额不够': 'Not enough drops', '现在最多转出 {0}': 'You can withdraw up to {0} now',
  '全站今天只剩 {0} 可以转出': 'Only {0} left for everyone today', '现在没开放': 'Not open right now', '你有 5 笔没付的转入，过一小时再开新的': 'You have 5 unpaid deposits. Start a new one in an hour', '金额太小': 'Amount too small',
  '全站今天的转出额度用完了，明天再来': 'Today’s withdrawals are used up. Try tomorrow', '有争议没还清，先不能转出': 'Settle your dispute before withdrawing',
  '有一部分雨额因为争议冻结了': 'Some drops are frozen by a dispute', '转出去了，{0} LDC 会先进 Credit 的待到账': 'Sent. {0} LDC will show as pending in Credit first',
  'Credit 没收：{0}。雨额已退回': 'Credit refused it: {0}. Your drops are back', 'Credit 没有明确答复，几分钟内会自动查清：要么到账，要么退回': 'Credit gave no clear answer. We check again within minutes: it arrives, or you get it back',
  '出错了，等会再试': 'Something went wrong. Try again later', '网络不太好': 'The network is not great', '付多少 LDC': 'LDC to pay', '转出多少': 'Amount',
  '全部': 'All', 'Credit 手续费 {0}%': 'Credit fee {0}%', '到账雨额': 'Drops you get', '对方到账 LDC': 'LDC that arrives',
  '有 {0} 雨额因为争议冻结了，原因在上面。': '{0} drops are frozen by a dispute. The reason is above.', '付的': 'all the',
  '手续费是 Credit 从收款里扣的，本站不另外收。付款时会跳到 Credit 输支付密码。付完在 Credit 发起争议，会按原价扣回 {0} 雨额，不够扣就冻结账号。': 'Credit takes the fee; Drip adds none. You enter your payment password at Credit. If you dispute the payment there later, {0} drops are taken back, and your account is frozen if you have fewer.',
  '全站今天还能转出 {0} / {1}。': '{0} of {1} left for everyone today.', '不如发个红包': 'Or send a red packet', '转出要被扣掉 {0}，只到账 {1}。发成红包一分不扣，{2} 全到大家手里。': 'Withdrawing costs {0} and {1} arrives. As a red packet it costs nothing: all {2} reaches people.', '转出要扣 {0}%。发成红包一分不扣，全到大家手里，雨额也能接着流动。': 'Withdrawing costs {0}%. A red packet costs nothing: all of it reaches people, and drops keep moving.',
  '稍等…': 'One moment…', '去 Credit 付款': 'Pay at Credit', '确认转出': 'Withdraw',
  '转入': 'Deposit', '转出': 'Withdraw', '转入、转出 Credit 还没开放。': 'Deposits and withdrawals are not open yet.',

  // Disputes
  '没成功。余额要够退才行，刷新后再试': 'That failed. You need enough drops to refund. Refresh and try again',
  '你在「{0}」买的「{1}」（订单 {2}）': 'what you bought from “{0}”, “{1}” (order {2}),', '你转给我的雨额': 'the drops you sent me',
  '你好，你在 LINUX DO Credit 对 Drip 的一笔转入发起了争议，但{0}用的就是这笔钱，现在我这边被冻结了。\n\n麻烦你在 Credit 撤销争议，或者在 Drip 再转入一次把欠的还上，冻结会自动解开。': 'Hi, you disputed a deposit to Drip on LINUX DO Credit, but {0} came from that money, and it is now frozen on my side.\n\nCould you withdraw the dispute at Credit, or deposit to Drip again to cover it? The freeze then lifts by itself.',
  'Drip 转入争议': 'Disputed Drip deposit', '@{0} 对「{1}」发起了争议': '@{0} disputes “{1}”', '{0} · {1} 雨额 · 订单': '{0} · {1} drops · order ', '他说：': 'They say: ',
  '这笔先冻结。{0} 前没处理，会自动退给他。': 'Frozen for now. If you do nothing by {0}, it is refunded.', '为什么拒绝？他会看到': 'Why? They will see this', '拒绝的理由': 'Reason for refusing',
  '确认拒绝': 'Refuse', '再想想': 'Not yet', '确认退 {0}': 'Refund {0}?', '退款': 'Refund', '拒绝': 'Refuse', '{0} 雨额被冻结了': '{0} drops are frozen',
  '@{0} 付给你的钱有争议': 'Money from @{0} is disputed', '、': ', ', '，经 {0} 到你这里': ', by way of {0}', '你手里这部分就是那笔钱{0}。': ' Your part is that money{0}.',
  '@{0} 把 LDC 转入 Drip，花掉之后又在 Credit 发起争议要回去。{1}': '@{0} deposited LDC to Drip, spent it, then disputed it at Credit.{1}', '来自红包「{0}」': 'From the red packet “{0}”',
  '卖给 @{0} 的「{1}」': '“{1}”, sold to @{0}', '建议先把服务停掉，比如禁用给他的链接。停了以后可以点退款，抵掉这笔。': 'Stop the service first, for example by disabling the link you gave them. Then refund to settle this.',
  '已停掉服务，退款': 'Stopped it, refund', '私信 @{0}，让他还上': 'Message @{0} about it', '他撤销争议或还清以后，会自动解冻。': 'It unfreezes once they withdraw the dispute or pay it back.',

  // Passphrases
  '至少填一个口令': 'Add at least one passphrase', '口令要 6–32 个字，「{0}」不行': 'Use 6–32 characters. “{0}” does not fit', '有两个口令一样': 'Two passphrases are the same',
  '口令 {0}': 'Passphrase {0}', '再加一个口令': 'Another passphrase', '例如 周末口令2026': 'e.g. weekend-2026', '删除口令 {0}': 'Remove passphrase {0}', '再加一个': 'Add another',
  '最多 {0} 个，后面 {1} 行没加进来': 'Up to {0}. The last {1} lines were left out',

  // One-time secrets
  '现在就存好，关掉后不再显示': 'Save this now. It is not shown again', '复制好了': 'Copied', '复制{0}': 'Copy {0}', '存好了': 'I saved it',

  // How to split
  '拼手气算法': 'How to split', '上下浮动百分比': 'Percent above and below',
  '每份在 0.01 到剩余均值的两倍之间随机，微信那种': 'Each share is 0.01 to twice the average of what is left, as in WeChat',
 
  '再随机一个例子': 'Another example',

  // Menu
  '跟随系统': 'Auto', '浅色': 'Light', '深色': 'Dark', '我的': 'My account', '雨额和记录': 'Drops and history', '发红包': 'Send', '红包广场': 'Square', 'LDC 商户': 'LDC merchant',
  '接入别的站': 'Connect sites', '管理后台': 'Admin', '外观': 'Theme', '语言': 'Language', '鼠标': 'Pointer', '吸附': 'Snap', '系统': 'System', '退出登录': 'Log out',

  // Connect
  'lafish 红包站': 'lafish', '有格子没填对': 'Something is not filled in right', '数量到上限了，先删掉不用的': 'You have reached the limit. Delete one you do not use', '已经不在了，刷新看看': 'It is gone. Refresh to see',
  '没成功，再试一次': 'That failed. Try again', '密钥': 'Key', '密钥##tab': 'Keys', '在通知…': 'Notifying…', '没连上': 'no connection', '对方收到了': 'They got it', '没成功：{0}': 'That failed: {0}', '登录后才能用。': 'Log in to use this.',
  '接入方式': 'Kind', '收款应用': 'Payment apps', '在 lafish 红包站用你的雨额发红包：建一把密钥，贴过去就行。抢到的人在 Drip 登录过才收得到。': 'Send red packets on lafish with your drops: make a key and paste it there. Only people who have logged in to Drip can receive them.',
  '名字': 'Name', '每天最多转出': 'Daily limit', '不限': 'No limit', '拿到密钥的人能把你的雨额转走，最多到这个上限；留空就是全部余额。上限要比你想发的红包大。只贴给信得过的站，不用了就删。': 'Anyone with the key can move your drops, up to this limit, or your whole balance if it is empty. It must be larger than the red packet you plan to send. Paste it only into sites you trust, and delete it when you are done.',
  '建一把密钥': 'Make a key', '每天最多 {0}': 'Up to {0} a day', '不限额': 'No limit', '{0} 用过': 'used {0}', '还没用过': 'never used', '确认删除': 'Delete?', '删除': 'Delete',
  '让你的站能收雨额，用的是易支付接口，跟 LINUX DO Credit 一个样子。付的雨额直接进你的余额，不收手续费。': 'Take drops on your own site through the epay API, just like LINUX DO Credit. Payments go straight to your balance, with no fee.',
  '付款的人会看到': 'Shown to people who pay', '主页': 'Home page', '通知地址': 'Notify URL', '付完回到': 'Return URL', '保存改动': 'Save', '建一个应用': 'Make an app', '不改了': 'Cancel', '{0} 笔': '{0} paid',
  '订单': 'Orders', '改': 'Edit', '旧 key 会失效，确认': 'Old key stops. Sure?', '换 key': 'New key', '在读…': 'Loading…', '已退款': 'Refunded', '买家发起了争议，去雨额页处理': 'Disputed. Answer it on the Drops page', '已通知': 'Notified',
  '在发': 'sending', '，会重试': ', will retry', '没通知到（{0}）{1}': 'Not notified ({0}){1}', '再通知': 'Notify again', '还没有人付过。': 'Nobody has paid yet.', '怎么接': 'How to connect', '易支付地址': 'Epay address', '下单': 'New order', '查单（GET）、退款（POST）': 'Query (GET), refund (POST)',
  'type 填 epay，签名用 MD5。付完会 GET 你的通知地址，要回 success，没回会再试 5 次。没付的订单 30 分钟过期。买家 7 天内可以发起争议，你 7 天没处理就自动退款；争议中查单的 status 是 0。': 'Set type to epay and sign with MD5. After a payment we GET your notify URL; answer “success”, or we try 5 more times. Unpaid orders expire in 30 minutes. Buyers can dispute for 7 days, and it is refunded if you do not answer within 7 days. A disputed order has status 0.',

  // Home
  '红包链接': 'a packet link', '打开红包': ' to open it', '帖子链接': 'a topic link', '查看帖子里的红包': ' to see its packets', '口令': 'Passphrase', '口令##box': 'a passphrase', '领取红包': ' to claim one',
  '大家公开发的红包': 'Red packets anyone can take', '拼手气或均分，可加口令': 'Lucky or equal, with a passphrase if you like', '我的雨额': 'My drops', '余额和记录': 'Balance and history', '填自己的 Credit 应用，直接发 LDC': 'Use your own Credit app to send LDC',
  '给 lafish 红包站用的密钥、收 💧 的应用': 'Keys for lafish, apps that take 💧', '只有你看得到': 'Only you see this', '没有用这个口令的红包': 'No red packet uses this passphrase', '回车打开这个红包': 'Press Enter to open it', '在找…': 'Looking…',
  '这个帖子里没有红包': 'No red packets in this topic', '回车用这个口令找红包': 'Press Enter to look up this passphrase', '红包链接、帖子链接、口令或命令': 'Packet link, topic link, passphrase or command', '输入': 'Enter ', '，或输入 / 使用命令': ', or / for commands',
  '清空': 'Clear', '还剩 {0} / {1} 份': '{0} of {1} left', '抢完了': 'All taken', '快捷入口': 'Shortcuts', '广场': 'Square', '记录': 'History',

  // Merchant
  'Credit 认得这组密钥，存好了，可以发 LDC 红包了': 'Credit knows this key. Saved: you can send LDC now', '没存：Credit 不认这组 Client ID 和密钥，或者它现在连不上。核对一下再试': 'Not saved: Credit does not accept this Client ID and key, or cannot be reached. Check them and try again',
  'Client ID 和密钥都要填': 'Fill in both the Client ID and the key', '没存上，再试一次': 'Not saved. Try again', '删掉了，密钥也清了': 'Deleted, key included', '还有 LDC 红包没抢完或没付清，等它们结束再删': 'Some LDC packets are still open or unpaid. Delete it when they are done',
  '没删掉，再试一次': 'Not deleted. Try again', '应用主页 URL': 'App home URL', '通知 URL': 'Notify URL', '登录后才能配置。': 'Log in to set this up.', '填自己的 Credit 应用，发红包时就能选 LDC：别人抢到，LDC 从你的号直接付给他，不经过本站。': 'Add your own Credit app and you can send LDC: it goes from your account straight to whoever grabs it, not through Drip.',
  '还没填': 'Not set', '已存好，要换才填': 'Saved. Fill in to change', '检查并保存': 'Check and save', '怎么拿到': 'Where to get it', '先在': 'Create an app in', 'credit.linux.do 的集市': 'the market at credit.linux.do', '创建一个应用，名字随便起': '. Any name will do', '创建后把 Client ID 和密钥填到上面，别的都不用填': 'Then copy its Client ID and key above. Nothing else is needed',
  '先知道这些': 'Good to know', '拿着这个密钥能从你的号往外发 LDC，最多到你的每日限额。单独给 Drip 建一个应用，不想用了就在这里删掉，再去 Credit 那边重置密钥。': 'This key can send LDC from your account, up to your daily limit. Make an app just for Drip. To stop, delete it here and reset the key at Credit.',
  '密钥加密后存库，存进去就不再显示。': 'The key is stored encrypted and never shown again.', 'Credit 按你的分发费率从到账里扣手续费，对方收到的会比抢到的少一点。': 'Credit takes your payout fee from what arrives, so people receive a little less than they grab.',
  '你的余额或当天额度不够时，红包会先暂停；已经抢到的份会留着，补上后自动补发。': 'If your balance or daily limit runs out, the packet pauses. Shares already grabbed are kept and paid once you top up.', '再点一次，确认删除': 'Tap again to delete', '删除商户': 'Delete merchant',

  // A red packet
  '手慢了，抢完了': 'Too late, all taken', '你已经抢过了': 'You already have a share', '还没到开抢时间': 'It is not open yet', '这个红包已经过期': 'This red packet has expired', '找不到这个红包': 'Red packet not found', '口令不对，再想想': 'Wrong passphrase. Think again', '要先登录': 'Log in first',
  '自己发的 LDC 红包自己抢不了，Credit 不让付给自己': 'You cannot grab your own LDC packet: Credit does not let you pay yourself', '发的人那边付不出 LDC 了，先暂停': 'The sender has run out of LDC, so it is paused', '你的号还收不了 LDC：先去 credit.linux.do 登录一次。改过用户名的话，在这里重新登录': 'Your account cannot receive LDC yet: log in at credit.linux.do once. If you changed your username, log in here again',
  '请求来源不对': 'Request from the wrong place', '服务器出错了，等会再试': 'Server error. Try again later', '{0} · {1} 的红包': '{0} · from {1}', '刚试过，过一分钟再来': 'Just tried. Come back in a minute', '还是不行：{0}': 'Still not working: {0}', '还有 {0} 份在等 Credit 答复': '{0} still waiting for Credit',
  '都付出去了': 'All paid', '没连上，再试一次': 'No connection. Try again', '{0} 小时 {1} 分': '{0} h {1} min', '{0} 分 {1} 秒': '{0} min {1} s', '{0} 秒': '{0} s', '加好了，现在有 {0} 个口令': 'Added. It now has {0} passphrases', '加不了：最多 32 个，而且要红包还没结束': 'Cannot add: 32 at most, and only while it is open', '没加上，再试一次': 'Not added. Try again',
  '你抢到了': 'You got', '已进雨额': 'Added to your drops', '抢到时已存进雨额': 'Added to your drops when you grabbed it', '已付到你的 Credit，扣完手续费到账': 'Paid to your Credit, less its fee', '发的人暂时付不出来，这份给你留着，会自动补发': 'The sender cannot pay right now. Your share is kept and will be paid', '在等 Credit 确认': 'Waiting for Credit', '{0} 的红包': 'From {0}',
  '拼手气': 'Lucky', '均分': 'Equal', ' · 均值 ±{0}%': ' · average ±{0}%', ' · 随机切': ' · wild', ' · 二倍均值': ' · classic', '拆红包': 'Open the red packet', '拆': 'Open', '结束': 'Over', '抢完': 'Gone', '暂停': 'Paused', '已发': 'Sent', '等等': 'Wait', '输入口令': 'Enter the passphrase', '提示：': 'Hint: ', '去 Drip 抢': 'Grab it on Drip', '登录后抢': 'Log in to grab', '开抢还有': 'Opens in',
  '发的人那边付不出 LDC 了。他补上以后，刷新就能继续抢。': 'The sender has run out of LDC. Once they top up, refresh to go on.', 'LDC 从你的 Credit 直接付给抢到的人。': 'LDC goes from your Credit straight to whoever grabs it.', '已抢 {0} 份，共 {1} 份': '{0} of {1} taken', '已结束': 'Over', '还剩': 'Left:', '/ {0} 份': '/ {0}', '链接已复制': 'Link copied', '分享链接': 'Share link',
  '付不出去：{0}': 'Cannot pay: {0}', '有几份还没付清': 'Some shares are not paid yet', '，红包先暂停了': ', and the packet is paused', '{0} 份等着付{1}。余额或密钥弄好后点一下，不点的话大约每半小时也会自动重试。': '{0} waiting to be paid{1}. Fix the balance or key and tap here. We also retry about every half hour.', '在付…': 'Paying…', '现在补发': 'Pay them now',
  '口令 · 现在有 {0} 个': 'Passphrases · {0} now', '算了': 'Never mind', '加进去': 'Add', '再加几个口令': 'Add passphrases', '口令只存了哈希，加过的看不到原文。': 'Only hashes are stored, so earlier ones cannot be shown.', '手气王和手速王': 'Luckiest and fastest', '手气王': 'Luckiest', '手气王 · 暂时领先': 'Luckiest so far', '手速王': 'Fastest', '谁抢到了': 'Who got it',

  // Paying
  '有争议没还清，先不能付': 'Settle your dispute before paying', '有一部分雨额因为争议冻结了，不够付': 'Some drops are frozen by a dispute, so there is not enough', '这笔订单过期了，回原来的站重新下单': 'This order has expired. Order again on the site you came from', '这笔已经付过了': 'Already paid', '这笔订单不在了': 'This order is gone', '没连上，刷新再试': 'No connection. Refresh and try again', '没成功，刷新看看这笔的状态': 'That failed. Refresh to see where it stands', '没连上。先刷新看看付没付成，再试': 'No connection. Refresh to see whether it went through before you try again',
  '找不到这笔订单': 'Order not found', '可能过期了，或者对方关掉了收款。': 'It may have expired, or the seller closed the app.', '{0} · 收款人 @{1}': '{0} · paid to @{1}', '付好了': 'Paid', '回到 {0}': 'Back to {0}', '争议中': 'In dispute', '卖家拒绝了争议': 'The seller refused the dispute', '争议已撤销': 'Dispute withdrawn', '原因：': 'Reason: ', '卖家：': 'Seller: ',
  '卖家 {0} 前没处理，就自动退给你。': 'If the seller does nothing by {0}, you get it back.', '{0} 前没处理，会自动退给买家。': 'If nothing is done by {0}, the buyer gets it back.', '解决了，撤销争议': 'Solved, withdraw the dispute', '哪里有问题？卖家会看到': 'What is wrong? The seller will see this', '争议原因': 'Reason for the dispute', '发起争议': 'Open a dispute', '东西没给或不对？发起争议': 'Not delivered, or not right? Open a dispute',
  '这笔订单过期了，回原来的站重新下单。': 'This order has expired. Order again on the site you came from.', '用 LINUX DO 登录后付款': 'Log in with LINUX DO to pay', '你有 {0}，不够付': 'You have {0}, which is not enough', '去转入': 'Deposit', '确认付款': 'Pay', '这是你自己的应用，付了余额不变，适合试一下。': 'This is your own app. Paying leaves your balance as it is, so it is good for a test.', '雨额直接付给收款人。有问题，7 天内可以在这个页面发起争议。': 'Drops go straight to the seller. If something is wrong, you can open a dispute here within 7 days.',

  // Sending
  '1 小时': '1 hour', '6 小时': '6 hours', '1 天': '1 day', '3 天': '3 days', '7 天': '7 days', '先填个总额': 'Enter a total', '一个红包最多 1000000': '1000000 at most', '每份至少 0.01，{0} 份至少要 {1}': 'At least 0.01 each: {0} shares need {1}', '先配置你的 LDC 商户': 'Set up your LDC merchant first', '雨额不够，还差 {0}': 'Not enough drops: {0} short', '选个开抢时间': 'Choose when it opens', '帖子链接认不出来': 'That is not a topic link',
  '有一部分雨额因为争议冻结了，去雨额页看看': 'Some drops are frozen by a dispute. See the Drops page', '有争议没还清，先不能发红包': 'Settle your dispute before sending', '没发出去，再试一次': 'Not sent. Try again', '发红包要先登录。': 'Log in to send a red packet.', '要先': 'First ', '填好自己的 Credit 应用': 'add your own Credit app',
  '总额': 'Total', '份数': 'Shares', '少一份': 'One less', '多一份': 'One more', '祝福': 'Wish',
  '出现在广场': 'Show on the Square', '帖子': 'Topic', '可选：linux.do/t/… 帖子链接': 'Optional: linux.do/t/…', '几个口令开同一个红包，每人只能抢一次。粘贴多行会拆开': 'Any of them opens it, once per person. Pasted lines are split', '提示': 'Hint', '可选：口令藏在一楼最后一句': 'Optional: look at the first post', '定时开抢': 'Open later',
  '多久后退回': 'Return after', '有人抢到才从你的 Credit 扣，先确认余额够 {0}': 'Charged to your Credit only when someone grabs. Make sure it has {0}', '发完雨额还剩': 'Drops left after this:',

  // Square and wallet
  '发红包时打开「出现在广场」的才会在这里。': 'Only packets sent with “Show on the Square” are here.', '广场上暂时没有红包。': 'No red packets here right now.', '抢到': 'Grabbed', '退回': 'Returned', '测试发放': 'Test drops', '站长调整': 'Adjusted by the admin', '收到转账': 'Received', '转账': 'Transfer', '争议': 'Dispute',
  '在向 Credit 确认这笔转入…': 'Checking this deposit with Credit…', '转入到账了': 'Your deposit is in', '还没看到付款。付了的话，过几分钟会自动到账。': 'No payment yet. If you paid, it arrives by itself in a few minutes.', '登录后才能看。': 'Log in to see this.', '领 100 测试雨额': 'Get 100 test drops',
  '你有转入在 Credit 发起了争议，还差 {0} 雨额没扣回。还清之前不能发红包和转出，之后收到的雨额会先拿来还；撤销争议会自动退回。': 'You disputed a deposit at Credit, and {0} drops are still owed. Until then you cannot send or withdraw, and drops you receive go towards it. Withdraw the dispute and you get them back.', '还没有记录。': 'Nothing yet.', '私信提醒': 'Messages', '重新登录一次就能收到': 'Log in again to get them', '争议、冻结、LDC 红包付不出去时，会在 LINUX DO 私信你': 'We message you on LINUX DO about disputes, freezes and LDC packets that cannot pay', '有事时私信我': 'Message me when needed', '争议、冻结、LDC 红包付不出去时，在 LINUX DO 私信你': 'On LINUX DO, about disputes, freezes and LDC packets that cannot pay',

  // Admin
  '没成功，再点一次「争议」试试。': 'That failed. Tap “Disputes” again.', '没有争议中的转入。': 'No disputed deposits.', '最省事的是去': 'The easiest way is to go to', '拒绝争议，LDC 就留在你号里。7 天不管，Credit 会自动退给对方。': 'and refuse the dispute: the LDC stays with you. After 7 days without an answer Credit refunds it.',
  '已经从他余额里全部扣回': 'all taken back from their balance', '还差 {0} 没扣回': '{0} still owed', '{0} 发现 · 争议 {1} · {2}': 'Seen {0} · {1} disputed · {2}', '{0} 左右自动退款': 'Refunded around {0}', '应该已经自动退款了': 'Probably refunded by now',
  '真的在 Credit 拒绝了？确认': 'Really refused it at Credit?', '我在 Credit 拒绝了': 'I refused it at Credit', '重新冻结': 'Freeze again', '放行收款人': 'Release receivers', '手里还有 {0}': 'still has {0}', '已经转出 {0}': '{0} withdrawn', '冻结 {0}': '{0} frozen', '追不回': 'Gone',
  '还有 {0} 个人，每人都更少。': '{0} more people, each with less.', '已放行，收款人能正常使用。': 'Released. Receivers can use it as usual.', '另外 {0} 是不到 0.10 的零头，或者没追到。': 'Another {0} is in crumbs under 0.10, or was not traced.', '经手的人或流水太多，只追了一部分。': 'Too many people or entries: only part of it was traced.',
  'LINUX DO 私信': 'LINUX DO messages', '今天发了 {0} / {1}': '{0} of {1} sent today', '还没开': 'Not set up', '排队 {0} · ': '{0} waiting · ', '要在 Cloudflare 填 MAIL_FROM 和 MAIL_TOKEN · ': 'Set MAIL_FROM and MAIL_TOKEN in Cloudflare · ', '{0}{1} / {2} 人收得到，其他人重新登录一次就行': '{0}{1} of {2} people can get them; the others need to log in again', '发了': 'Sent', '排队': 'Waiting', '没发成': 'Failed',
  '有格子没填对：费率是 0–50 的整数，金额最多两位小数': 'Something is off: rates are whole numbers from 0 to 50, amounts have at most two decimals', '换 Client ID 要连密钥一起填': 'A new Client ID needs its key too', '还有转出没查清，等它们结束再换 Client ID': 'Some withdrawals are still open. Change the Client ID when they are done', '测试雨额还开着，不能开转入转出': 'Test drops are on, so deposits and withdrawals stay off', '账上还有测试雨额，要先清空': 'There are still test drops. Clear them first',
  '现在谁都能白领测试雨额。先关掉它、清空测试数据，才能打开转入和转出，不然假雨额会被换成你的真 LDC。': 'Anyone can take free test drops now. Turn that off and clear the test data before opening deposits and withdrawals, or fake drops would be exchanged for your real LDC.', '账上还有领过的测试雨额。先清空测试数据，才能打开转入和转出。': 'Some test drops were handed out. Clear the test data before opening deposits and withdrawals.',
  '保存好了': 'Saved', '没存上': 'Not saved', 'Credit 认得这组密钥': 'Credit knows this key', '没有答复': 'no answer', '不对劲：{0}': 'Something is off: {0}', '先存好 Client ID 和密钥': 'Save the Client ID and key first', 'Credit 集市应用': 'Credit market app', '在 credit.linux.do 的集市单独建一个应用，': 'Make a separate app in the market at credit.linux.do. ', '不要开测试模式': 'Leave test mode off',
  '：开着时别人付不了款，只有你自己能付，而且不扣钱也算到账。密钥加密后存库，存进去就不再显示。': ': with it on, only you can pay, and payments count without any money moving. The key is stored encrypted and never shown again.', '费率和上限': 'Rates and limits', '转入手续费': 'Deposit fee', '转出手续费': 'Withdrawal fee', '每日转出上限': 'Withdrawals per day', '单笔最少': 'Smallest amount', '，{0} 笔还没查清': ', {0} still unclear',
  '要和你的 Credit 等级一致。转入填低了，差价由你垫；转出那格只影响显示，实际扣多少看 Credit 的分发费率。今天已转出 {0}{1}。你自己在 Credit 花掉的也占这个上限，站里看不到。': 'Match your Credit level. If the deposit fee is too low, you pay the difference. The withdrawal fee is only for display; Credit applies its own payout rate. Withdrawn today: {0}{1}. What you spend at Credit counts too, and Drip cannot see it.',
  '开放转入': 'Allow deposits', '开放转出': 'Allow withdrawals', '测一下密钥': 'Test the key', '保存': 'Save', '好了，{0} 现在有 {1}': 'Done. {0} now has {1}', '扣完会变成负数，不行': 'That would go below zero', '金额或理由不对': 'Check the amount and the reason', '失败了': 'That failed', '栏目': 'Section', '总览': 'Overview', '用户': 'Users', '流水': 'Ledger', '争议 {0}': 'Disputes {0}', '争议##tab': 'Disputes', '商户': 'Merchant',
  '你的 Credit 号里至少留': 'Keep at least this in your Credit account', '可用加未来的 LDC 合计。其中': 'Available and pending LDC together. Of that, ', '可用': 'available', '要有': ' must be', '，够今天转出。': ' to cover today’s withdrawals.', '大家钱包里': 'In wallets', '红包里没抢的': 'In open packets', '正在转出': 'Being withdrawn', '争议里，会被退走': 'Disputed, may be refunded', '另外有人因为争议还欠着 {0}，这部分已经是你垫的。': 'Another {0} is owed because of disputes. You are covering it.',
  '今天来过 {0}': '{0} today', '红包': 'Red packets', '进行中 {0}': '{0} open', '今天被抢': 'Grabbed today', '份': 'shares', '钱包里': 'In wallets', '所有人余额合计': 'All balances together', '红包里': 'In packets', '还没被抢的': 'Not grabbed yet', '应有总量': 'Should exist', '发放 + 调整 + 转入 − 转出': 'issued + adjusted + deposits − withdrawals', '钱包里 + 红包里，应该正好等于应有总量。对不上就是有 bug。': 'Wallets plus packets must equal what should exist. If not, there is a bug.',
  '用户名或 ID': 'Username or ID', ' · 欠 {0}': ' · owes {0}', '最近 {0}': 'Last seen {0}', '给 {0} 调雨额': 'Adjust drops for {0}', '金额': 'Amount', '理由': 'Reason', '会写进流水，对方看得到': 'Goes in the ledger; they can see it', '加': 'Add', '扣': 'Take', '：{0}': ': {0}', '{0} · 余额 {1}': '{0} · balance {1}',

  // Tokens, gates, my packets
  '令牌': 'Token', '令牌##tab': 'Tokens', '每天最多发 {0}': 'Sends up to {0} a day', '只能看和领': 'Looks and grabs only', '改上限': 'Limit', '每天最多': 'Per day', '不能发': 'No sending',
  '给你自己的程序用，比如 hb：看广场、看红包、领红包、查余额。它碰不到转出和设置。': 'For your own programs, such as hb: see the Square and packets, grab, read your balance. It cannot withdraw or change settings.', '也能发红包': 'May send too', '只能发雨额，不能发 LDC': 'Drops only, not LDC', '每天最多发': 'Sends per day at most',
  '令牌等于你本人，别贴到别人的站。漏了就在这里删，马上失效。': 'A token acts as you, so do not paste it into other sites. If it leaks, delete it here and it stops at once.', '建一个令牌': 'Make a token', '怎么调用：': 'How to use it: ',
  '谁能抢': 'Who can grab', '都行': 'Anyone', '允许令牌领': 'Allow tokens',
  '你的信任等级不够。刚升级的话，重新登录一次': 'Your trust level is too low. If it just went up, log in again', '发的人不让程序领': 'The sender does not allow programs', ' · {0} 级以上': ' · level {0}+', '这个红包要 LINUX DO 信任等级 {0} 级以上。刚升级的话，重新登录一次就行。': 'This needs LINUX DO trust level {0} or higher. If yours just went up, log in again.',
  '再点一次，结束红包': 'Tap again to end it', '提前结束': 'End early', '结束后没人能再抢，已经抢到的照付。': 'Nobody can grab after that. Shares already grabbed are still paid.', '结束后没人能再抢，剩下的立刻退回雨额。': 'Nobody can grab after that, and what is left returns to your drops at once.',
  '再往前': 'Earlier', '我的红包 · Drip': 'My packets · Drip', '我的红包': 'My packets', '我发的和我抢到的': 'Sent and grabbed', '我发的': 'Sent', '我抢到的': 'Grabbed', '已结束，抢走 {0} / {1} 份': 'Over, {0} of {1} taken', '还没发过红包。': 'You have not sent any yet.', '还没抢到过红包。': 'You have not grabbed any yet.',

  // Preview
  '设置': 'Settings', 'UI 预览 · Drip': 'UI preview · Drip', 'UI 预览': 'UI preview', '每个框都是真页面，数据是假的，随便点。不用登录，也不会动到真账。': 'Every frame is the real page with made-up data. Tap anything: no login, and no real balance is touched.', '框的大小': 'Frame size', '手机': 'Phone', '电脑': 'Desktop', '分组': 'Groups', '零件': 'Parts', '单独打开': 'Open', '预览，都是假数据 · 看全部': 'Preview with made-up data · See all',
  '按钮': 'Buttons', '主要': 'Primary', '普通': 'Plain', '危险': 'Dangerous', '不能点': 'Disabled', '出错时会抖': 'Shakes on errors', '选择': 'Choices', '开关': 'Switch', '数字': 'Numbers', '换一个数': 'Another number', '换一个词': 'Another word', '文字': 'Text', '大标题': 'Large title', '标题': 'Title', '小标题': 'Headline', '正文': 'Body', '说明': 'Subhead', '注脚': 'Footnote', '颜色': 'Colors', '再显示': 'Show again', '读取中': 'Loading', '图标': 'Icons',
  '首页和菜单': 'Home and menu', '首页': 'Home', '首页，没登录': 'Home, logged out', '头像菜单': 'Account menu', '设置，没登录': 'Settings, logged out', '广场，空的': 'Square, empty',
  '能抢，有人在抢': 'Open, others grabbing', '要口令：{0}': 'Passphrase: {0}', '还没开抢': 'Not open yet', '抢到了': 'Grabbed', '过期了': 'Expired', '等级不够': 'Level too low', '没登录': 'Logged out', 'LDC 红包': 'LDC packet', 'LDC，等着补发': 'LDC, waiting to be paid', 'LDC，我付不出去了': 'LDC, I cannot pay',
  '发雨额': 'Send drops', '发 LDC，没配商户': 'Send LDC, no merchant', '还没发过': 'None sent yet', '余额和流水': 'Balance and ledger', '被冻结，还有争议要处理': 'Frozen, with a dispute to answer', '自己有争议没还清': 'Owing after a dispute', '新用户': 'New user',
  '付款': 'Payment', '订单过期': 'Order expired', '接入和商户': 'Connections and merchant', '只显示一次的密钥': 'Secret shown once', 'LDC 商户，没填': 'LDC merchant, not set', 'LDC 商户，填好了': 'LDC merchant, set',
  '页面': 'Pages', '接入': 'Connect', '还没有密钥。': 'No keys yet.', '还没有令牌。': 'No tokens yet.', 'Duo 合上': 'Duo shut', 'Duo 展开': 'Duo open', '滑块': 'Slider', '转入刚到账': 'Deposit just in',
  '没找到这个人。没登录过 Drip 的人本来就抢不了': 'No such person here. Somebody who never logged in to Drip cannot grab anyway', '这是你自己': 'That is you', '最多 200 个': '200 at most', '黑名单': 'Blocked', '移出': 'Remove', 'LINUX DO 用户名': 'LINUX DO username', '拉黑': 'Block', '他们抢不了你的红包，页面上只会说「抢不了」。': 'They cannot grab your red packets. The page only tells them it is not for them.', '你的号被站长封了，不能抢也不能发红包：{0}。雨额还是你的，可以转出。': 'Your account is banned from grabbing and sending: {0}. Your drops are still yours to withdraw.', '你的号被站长封了': 'Your account is banned', '你的号被站长封了：{0}': 'Your account is banned: {0}', '这个红包你抢不了': 'You cannot grab this one', '已拉黑': 'Blocked', '确认拉黑': 'Block them?', '解封了 {0}': '{0} is no longer banned', '封了 {0}': '{0} is banned', '不能封站长，理由也要写': 'Admins cannot be banned, and a reason is needed', '封了的': 'Banned', '已封': 'Banned', '{0} 被封了': '{0} is banned', '封 {0}': 'Ban {0}', '解封': 'Lift the ban', '对方看得到': 'They will see it', '封禁': 'Ban', '不能抢、不能发，密钥也转不出去。余额还在，能转出到 Credit。': 'No grabbing, no sending, and keys stop working. The balance stays and can be withdrawn to Credit.', '被发的人拉黑了': 'Blocked by the sender', '被站长封了': 'Banned',
  'LINUX DO 的红包站': 'Red packets for LINUX DO', '抢到的是雨额，1 雨额 = 1 LDC。能接着发红包，也能转到 LINUX DO Credit。': 'What you grab is drops: 1 drop = 1 LDC. Send them on in a red packet, or move them to LINUX DO Credit.', '正在发的红包': 'Red packets open now', '正在发': 'Open now', '去广场': 'Go to the Square', ' · 要口令': ' · needs a passphrase',
  '搜用户名': 'Search by username', '一天还没查清的转出': 'Withdrawals unclear for a day', '确认付过了': 'Yes, it was paid', '付过了': 'Paid', '确认退回': 'Yes, refund', '先去 Credit 用订单号查一下有没有付出去。付过了却点退回，这笔就亏了。': 'Look the order up at Credit first. Refunding one that was paid loses that money.',
  '这里什么都没有': 'Nothing here', '链接可能少了一截，或者这个页面搬走了。': 'The link may be cut short, or the page has moved.', '链接最后那 8 位不对。复制来的话，看看结尾是不是少了。': 'The last 8 characters of the link are wrong. If you copied it, check the end.', '没登录上': 'Login did not work', '登录页开得太久，或者在两个标签里都点了登录。再来一次就好。': 'The login page was open too long, or you started it in two tabs. Just try again.', '你没有同意登录': 'You did not allow the login', '没关系，不登录也能逛广场、看红包。要抢的时候再登录。': 'That is fine. You can look around without it, and log in when you want to grab.', '这个号登录不了': 'This account cannot log in', 'LINUX DO 说它还没激活，或者被停用了。': 'LINUX DO says it is not active yet, or was suspended.', 'LINUX DO 没有回应': 'LINUX DO did not answer', '登录要经过它。过一会再试。': 'Logging in goes through it. Try again in a while.', '这笔付款打不开': 'This payment cannot be opened', '那个站传来的信息不对，要它的站长去改。把下面这句发给他。': 'The other site sent something wrong, and its owner has to fix it. Send them the line below.', '这里只有站长能进': 'Only the site owner can enter', '你要是站长，先用站长的号登录。': 'If that is you, log in with the owner account.', '服务器出错了': 'Our server failed', '过一会再试。刚才要是在发红包或者转出，先看一眼记录，别急着再点一次。': 'Try again in a while. If you were sending or withdrawing, look at your history first before doing it again.', '看看网络，或者过一会再试。': 'Check your network, or try again in a while.', '出错编号 {0}': 'Error number {0}', '再登录一次': 'Log in again', '再试一次': 'Try again', '出错': 'Errors', '404，找不到页面': '404, no such page', '400，没登录上': '400, login failed', '400，付款参数不对': '400, bad payment', '401，没同意登录': '401, login refused', '403，不是站长': '403, not the owner', '500，服务器出错': '500, server error', '502，LINUX DO 没回应': '502, LINUX DO silent',
  '开抢时间': 'Opens at',
  '怎么分': 'Split', '用什么发': 'Paid in', '从你的 Credit 直接付，对方到账要扣手续费': 'Paid straight from your Credit; its fee comes off what they get', '所有人': 'Everyone', '{0} 级以上': 'Level {0} and up', '没抢完就退回': 'Rest comes back after', '多久后结束': 'Ends after', '拼手气，差不多': 'Lucky, close together', '拼手气，拉大差距': 'Lucky, wide apart', '每份都在均值上下浮动': 'Every share is near the average', '可能有人拿走一大半，也可能只有 0.01': 'Someone may take most of it, or only 0.01', '每人一样多': 'The same for everyone', '恭喜发财，大吉大利': 'Good fortune to you', '每人 {0}': '{0} each', '比如这样：最多 {0}，最少 {1}': 'For example: most {0}, least {1}', '塞进红包': 'Send', '今天': 'Today', '昨天': 'Yesterday', '1 雨额 = 1 LDC': '1 drop = 1 LDC',
};
