import * as THREE from 'three';
import { getUiStage } from './display/ui-stage';
import { isEn } from './i18n';

/**
 * 菜市场市井热梗气泡台词库（离线批量制作 + 人工筛选原味保留，0 运行时 Token 成本、0 延迟）：
 * - 按场景分为 16 大类共 168 条接地气短句（完整保留用户指定的原味网梗喜剧台词）；
 * - 复用不超过 3 个轻量 DOM 投影气泡节点，按节流冷却挂接至摊贩、挑担阿姨或鱼市总管头顶。
 */

export type BarkCategory =
  | 'steal_fish'
  | 'steal_gold'
  | 'steal_bread'
  | 'hit_orange'
  | 'hit_leaf'
  | 'outrage_chase'
  | 'wall_escape'
  | 'rope_walk'
  | 'catnip_smash'
  | 'auntie_bump'
  | 'auntie_pushed'
  | 'charmer_daze'
  | 'boss_entry'
  | 'boss_net'
  | 'boss_hit'
  | 'outrage_fever_fall';

export interface BarkLine {
  readonly zh: string;
  readonly en: string;
}

export const VENDOR_BARK_BANK: Record<BarkCategory, readonly BarkLine[]> = {
  steal_fish: [
    { zh: '站住！那条大草鱼是我留着今晚炖汤的！', en: 'Hold it! That carp is for my dinner stew!' },
    { zh: '好家伙，连我摊上最肥的鲫鱼都敢叼！', en: 'Hey! Hands off my fattest crucian carp!' },
    { zh: '这猫没交定金怎么直接咬着跑了？！', en: 'You did not pay the deposit for that fish!!' },
    { zh: '抢鱼不给钱，当这菜市场是你家客厅啊！', en: 'Stealing without paying—think this is your living room?!' },
    { zh: '别跑！快把昨晚刚进货的活鲤鱼吐出来！', en: 'Stop! Spit out that fresh carp right now!' },
    { zh: '哎哟我的老顾客专供，你小子一口叼走了！', en: 'That was reserved for my VIP regular!!' },
    { zh: '今天第几回看见这只胖橘零元购了？！', en: 'Shoplifting again?! Where is market security!' },
    { zh: '哈基米你别嚣张，我刚磨好的扫把不认猫！', en: 'Do not test me, Hajimi—meet my broom!' },
    { zh: '扫码！最起码给我扫个两毛钱再来叼啊！', en: 'Scan the QR code at least before bolting!' },
    { zh: '看背影就知道是老惯犯，昨天也来顺过一条！', en: 'Same getaway stride from yesterday!!' },
    { zh: '老板血亏！这单直接贴钱喂猫！', en: 'Straight bankruptcy—feeding stray bandits for free!' },
    { zh: '这猫嘴怎么比外卖箱还大？！', en: 'How does so much fish fit in one cat mouth?!' },
  ],
  steal_gold: [
    { zh: '天杀的！！那是镇店双倍大金鱼啊！！', en: 'MY PRIZE DOUBLE-GOLD KOI!! STOP THAT CAT!!' },
    { zh: '快拦住它！那条金鱼值我半个月房租！', en: 'Grab it! That golden fish is half my rent!!' },
    { zh: '哎哟祖宗！吃普通鱼就算了你还挑金的叼？！', en: 'Why did you have to pick the shiny golden one?!' },
    { zh: '镇店之宝被一嘴咬走了，今天白干！', en: 'Store mascot snatched right off the ice!!' },
    { zh: '两条算一条？你嘴里叼着的是发财大金鱼啊！', en: 'Hey! Put back my lucky golden centerpiece!' },
    { zh: '街坊邻居快搭把手！黄金大鱼要飞啦！', en: 'Neighbors help! The golden trophy fish is escaping!' },
    { zh: '这哈基米比我还会挑货，专挑最贵的！', en: 'This cat has better taste in premium fish than me!' },
    { zh: '吐出来！那是给财神爷留着看的金鱼！', en: 'Drop it! That golden fish is good luck!' },
    { zh: '完蛋，老板娘回来非把我挂墙上不可！', en: 'If the missus sees that gold fish gone, I am toast!' },
    { zh: '真成菜市场打劫金店了是吧？！', en: 'Robbing a fish stand like a jewelry heist?!' },
  ],
  steal_bread: [
    { zh: '喂！刚出炉的法棍你叼走当盾牌是吧？！', en: 'Hey! That fresh baguette is not body armor!' },
    { zh: '偷鱼还顺带进货早点，营养挺均衡啊你！', en: 'Fish AND bakery carbs?! Balanced bandit diet!' },
    { zh: '刚刷好黄油的面包被猫舔了一嘴！', en: 'I just buttered that loaf five seconds ago!' },
    { zh: '别跑！面包掉渣都要扣在我绩效上！', en: 'Crumbs everywhere—who cleans my display shelf?!' },
    { zh: '它嘴里塞了法棍居然还能再咬鱼？！', en: 'Chewing a whole baguette and STILL looting?!' },
    { zh: '连烤盘都差点让这猫拖走了！', en: 'Almost dragged my baking tray down the block!' },
    { zh: '小心噎着！……呸，先还我面包钱！', en: 'Careful choking—wait no, pay for my bread!' },
    { zh: '今天全街面包房都在防着一只猫！', en: 'Every bakery on the block is on high alert!' },
    { zh: '谁家好猫拿法棍挡扫把啊？！', en: 'Parrying brooms with a crusty loaf?! Unfair!' },
    { zh: '这猫嘴跟四次元口袋一样能装！', en: 'Its cheeks are literally a bottomless bag!' },
  ],
  hit_orange: [
    { zh: '哎哟！谁拿十块钱一斤的赣南脐橙当暗器！', en: 'Ouch!! Ten-buck premium oranges as shuriken?!' },
    { zh: '嘶——这橘子汁怎么全溅我眼睛里了！', en: 'Agh! Citrus juice right in the eyeballs!!' },
    { zh: '我这脚下打滑是要上春节联欢晚会吗？！', en: 'Slipping like a cartoon banana peel!!' },
    { zh: '哪来的连环滚橙？！把老腰都闪了！', en: 'Where did that rolling orange cannon come from?!' },
    { zh: '站都站不稳了！水果摊你别瞎起哄啊！', en: 'Fruit stand! Stop supplying ammo to the cat!' },
    { zh: '滴答滴答旋转起飞，本大爷晕橙了！', en: 'Spinning out of control—orange dizzy spell!' },
    { zh: '被一颗甜橙干翻在自家门口太丢脸了！', en: 'Taken down by a fresh navel orange! Shameful!' },
    { zh: '别转了别转了！菜市场地面全成溜冰场了！', en: 'Stop spinning! The pavement turned into an ice rink!' },
    { zh: '这橙子是不是充了钱的？！砸得这么准！', en: 'Homing oranges?! Who tuned that aimbot?!' },
    { zh: '我招谁惹谁了，追个猫还吃一记暴击！', en: 'Just chasing a thief and ate a citrus crit!' },
    { zh: '救命！被甜滋滋的暗算原地陀螺转！', en: 'Turned into a spinning top by a rogue orange!' },
  ],
  hit_leaf: [
    { zh: '唔——看不见了！哪片大芹菜糊脸上了！', en: 'Mmph—blinded! Giant celery leaf across my eyes!' },
    { zh: '谁把刚洗的菜叶当头套扣我脑袋上了？！', en: 'Who threw wet cabbage straight onto my face?!' },
    { zh: '救命！我绿了！我视野黑屏了！', en: 'Help! Full screen green leaf blindness!' },
    { zh: '这大白菜比我老花镜片还遮视线！', en: 'Fresh greens blocking my entire FOV!!' },
    { zh: '哈欠——这棵香菜味儿直冲天灵盖！', en: 'Achoo! Fresh coriander straight up the nose!' },
    { zh: '往哪跑啊？！路边砖头都要撞上了！', en: 'Cannot see a thing! Moving straight into the curb!' },
    { zh: '蔬菜摊你跟我有仇是不是？！净往脸上飞！', en: 'Veggie stall! Why target my face specifically?!' },
    { zh: '摘不下来了！怎么还自带强力吸附啊！', en: 'Stuck like static cling! Get this leaf off me!' },
    { zh: '前面是不是墙？我听不见猫跑去哪了！', en: 'Is that a wall?! Where did the cat go?!' },
    { zh: '有有机绿色蔬菜糊脸，这波算强制护眼了……', en: 'Organic veggie eye mask—did not ask for this spa!' },
  ],
  outrage_chase: [
    { zh: '满嘴塞成那样还不走，全街兄弟抄家伙追！！', en: 'Cheeks stuffed to the brim—EVERYBODY CHASE!!' },
    { zh: '这猫贪心到连下巴都收不起来了，给我堵死它！', en: 'Too greedy to close its mouth—box it in!' },
    { zh: '触发全街公愤了！今天谁也别想让它下墙！', en: 'Market-wide outrage! Do not let it reach the wall!' },
    { zh: '红光大圈都亮起来了，大家伙一起上啊！', en: 'Outrage ring lit up! All stalls assemble!' },
    { zh: '一嘴叼这么多鱼不吐出来半条，当街坊不存在吗？！', en: 'Zero respect for the whole block—get it!!' },
    { zh: '东头鱼摊到西头菜摊全部出动！捉拿贼猫！', en: 'East stall to west stall—full street lockdown!' },
    { zh: '贪心没好下场！追上去抖掉它一嘴鱼！', en: 'Greed catches up! Shake those fish loose!' },
    { zh: '别让它溜回墙头！前面的人给我架起扫把阵！', en: 'Block the wall! Form a broom line ahead!' },
    { zh: '看它摇摇晃晃跑不动了吧，冲鸭！！', en: 'Mouth overloaded! Full speed charge!!' },
    { zh: '这回要是让它跑了，全街老板脸面无存！', en: 'If it escapes with that haul, we lose all street cred!' },
  ],
  wall_escape: [
    { zh: '靠！！这死猫怎么嗖一下直接上墙了？！', en: 'WHAT?! Straight up a three-meter wall?!' },
    { zh: '有本事下来单挑啊！蹲墙头炫鱼算什么英雄好汉！', en: 'Come down here and fight fair instead of gloating!' },
    { zh: '快拿梯子！它跑墙顶上比平地还快！', en: 'Bring a ladder! It sprints faster up there!' },
    { zh: '怎么带起闪电了？！这是猫还是避雷针啊！', en: 'Sparks flying off its tail—is that a lightning rod?!' },
    { zh: '完蛋，一跃上墙追不到了，只能在墙根干瞪眼！', en: 'Stuck down here staring up at the wall again...' },
    { zh: '墙头那么高它怎么连跨栏带蹦迪的？！', en: 'Parkouring hurdles to music on top of the wall?!' },
    { zh: '别看！它在上面冲咱们吐舌头呢！', en: 'Look! It is sticking its tongue out from the roof!' },
    { zh: '等它跳下来送鱼！都在墙根底下守株待猫！', en: 'Camp the base! Catch it when it drops down!' },
    { zh: '这墙是谁砌的？一点防猫涂层都不刷！', en: 'Who built these walls without anti-cat grease?!' },
    { zh: '居然还能一边上墙一边踩节拍加速……', en: 'Turbo-boosting to the rhythm right above us!' },
  ],
  rope_walk: [
    { zh: '这猫怎么还会走高空钢丝？！杂技团跑出来的吧！', en: 'Tightrope acrobatics?! Did a circus lose its cat?!' },
    { zh: '下面全堵死了它居然横着滑绳换到对面墙去了！！', en: 'Ziplining across the clothesline to the other side!!' },
    { zh: '别把王大妈晒的被单踩脏了喂！！', en: 'Hey! Do not get paw prints on Auntie’s laundry!' },
    { zh: '好家伙！跨街走绳顺带躲掉两只扫把，秀麻了！', en: 'Dodged two brooms mid-air on a laundry wire!' },
    { zh: '快往对面跑！它已经滑过去对侧墙头了！', en: 'Sprint across the street—it swapped walls!' },
    { zh: '连晾衣绳床单都能跳过去？！重力对它失效了吗！', en: 'Vaulted right over the hanging bedsheet!!' },
    { zh: '今天算是见识到什么是飞檐走壁哈基米了！', en: 'Peak ninja Hajimi walking on laundry twine!' },
    { zh: '我脖子仰酸了，这猫怎么满天飞来飞去！', en: 'My neck hurts watching it fly across the alley!' },
    { zh: '哪家的晾衣绳这么结实，吊个胖橘都不带晃的！', en: 'Heavy-duty clothesline holding a whole chonky cat!' },
    { zh: '连人带鱼一起空中换边，气死老夫了！', en: 'Swapping walls mid-air with my fish in its teeth!' },
  ],
  catnip_smash: [
    { zh: '让开让开！！这猫吸了薄荷变泥头车了！！', en: 'CLEAR THE LANE!! CATNIP BULLDOZER INCOMING!!' },
    { zh: '连摊带人一起掀翻？！谁把猫薄荷掉地上的！', en: 'FLIPPED THE WHOLE STALL?! Who dropped catnip here?!' },
    { zh: '啊——我的木头板凳和冰鲜框全飞上天了！', en: 'My wooden bench and fish crates went flying!!' },
    { zh: '快躲墙角！它双眼放绿光开启无双模式了！', en: 'Hug the wall! Glowing green eyes—pure berserk mode!' },
    { zh: '别拦我！今天不赔我两千块摊位费不算完——啊！！', en: 'You owe me stall repairs—WHOA!! *crashes*' },
    { zh: '这哪里是小猫咪，这分明是高速重型拆迁队！', en: 'That is not a kitten—it is a demolition crew!' },
    { zh: '全街鱼摊像保龄球一样被一波撞飞！', en: 'Knocked us down like bowling pins across the street!' },
    { zh: '吸嗨了连顺鱼都不上桌，刮阵风就把鱼刮走了！', en: 'Looted my fish just by sprinting past in a hurricane!' },
    { zh: '救命啊！菜市场今天改行当泥头车赛场了吗！', en: 'Market turned into a monster truck arena!!' },
    { zh: '谁敢挡道直接上天旋转三周半！', en: 'Anyone in the way gets launched three spins high!' },
  ],
  auntie_bump: [
    { zh: '小兔崽子往哪挤！耽误阿姨去跳广场舞啦！', en: 'Watch where you run! Making Auntie late for dance!' },
    { zh: '哎哟小猫咪！把阿姨的扁担都快撞歪咯！', en: 'Whoa kitty! Almost tipped my carrying pole!' },
    { zh: '看路看路！嘴里叼的鱼差点甩进阿姨菜篮里！', en: 'Eyes ahead! Almost dropped your fish in my basket!' },
    { zh: '大早上这么着急投胎去偷哪家的鱼呀？！', en: 'Sprinting so fast—whose fish stall did you rob?!' },
    { zh: '阿姨这扁担沉着呢，小家伙可撞不过我哟！', en: 'Heavy shoulder baskets—cannot push Auntie around!' },
    { zh: '哎呀小心脚下！把白菜叶子踩坏要赔的呀！', en: 'Careful! Do not trample my fresh cabbages!' },
    { zh: '让让路咯！阿姨两筐百斤鲜菜要过窄道哩！', en: 'Make way! Hundred pounds of veggies coming through!' },
    { zh: '小调皮！挨一下记记性，别跟商贩瞎胡闹！', en: 'Naughty furball! Slow down in this narrow lane!' },
    { zh: '后面好多老板追着你呢，可别撞着阿姨膝盖！', en: 'Half the street is chasing you—mind Auntie’s knees!' },
    { zh: '稳当点稳当点，窄道里横冲直撞可不行哟！', en: 'Easy there—no reckless speeding in the side alley!' },
  ],
  auntie_pushed: [
    { zh: '哎哟乖乖！！这灰胖猫怎么跟坦克一样沉！！', en: 'OH MY!! That chonky cat hits like a bulldozer!!' },
    { zh: '我嘞个豆，挑这么重两筐菜反倒被猫撞退三步！', en: 'Bumped three steps back by a pure solid loaf of cat!' },
    { zh: '好结实的大团子！阿姨完全没撼动它半步！', en: 'Built like a tank! Did not even budge that puffball!' },
    { zh: '现在的英短伙食这么好吗？重装装甲猫啊这是！', en: 'What do they feed British Shorthairs?! Pure steel!' },
    { zh: '扁担都晃出火星子了，让大团子先过让大团子先过！', en: 'Coming through! Make way for the armored chonker!' },
    { zh: '被它软乎乎的肚子顶飞了半米，神奇！', en: 'Bounced half a meter off that plush belly!!' },
    { zh: '得得得，阿姨让道！这吨位惹不起惹不起！', en: 'Alright alright, Auntie yields! Heavyweight champ!' },
    { zh: '好家伙，嘴里还叼着护盾面包一往无前！', en: 'Charging straight ahead behind croissant armor!' },
  ],
  charmer_daze: [
    { zh: '嘶……哪来的雪白大仙女猫……好想摸一把爪垫……', en: 'Aww… snowy fluffball… must resist petting…' },
    { zh: '这水汪汪大眼睛……偷、偷就偷一条吧……哎不对！', en: 'Those sparkling eyes… wait no—STOP STEALING!!' },
    { zh: '血槽空了！我举起来的扫把怎么下不去手了？！', en: 'Critically charmed! Cannot bring myself to swing…' },
    { zh: '太萌了犯规！！菜市场允许这么卡哇伊的存在吗！', en: 'Illegally cute!! Unfair market stun aura!' },
    { zh: '等、等会儿再追……先让我看两眼那蓬松大尾巴……', en: 'Give me one second… look at that fluffy tail…' },
    { zh: '哈基米怎么还能长成白月光啊！心都要化了！', en: 'Heart melted into puddle—forgot what I was chasing!' },
    { zh: '手腕突然使不上劲了……算了就当投喂仙猫吧……', en: 'Broom feels heavy… maybe just one free fish snack…' },
    { zh: '清醒一点啊老王！它嘴里的鱼自己吸过去了！！', en: 'Snap out of it! The fish just floated into its mouth!!' },
    { zh: '原地硬直 0.8 秒！被这团雪白棉花糖控住了！', en: 'Dazed 0.8s by pure snow-white marshmallow aura!' },
    { zh: '谁家千金大白猫溜出来零元购啊，萌死个人！', en: 'Fancy cloud princess doing cute shoplifting!' },
  ],
  boss_entry: [
    { zh: '整条街的鱼都被你洗劫了，今天必须绝育！！', en: 'LOOTED THE WHOLE BLOCK?! NEUTER TIME TODAY!!' },
    { zh: '踩塌地砖也要抓到你！全鱼市听老子总管号令！！', en: 'Shaking the bricks—THE MARKET BOSS IS HERE!!' },
    { zh: '哪只小贼猫天天让我账本亏红字？！出来受死！', en: 'Which little furball wrecked my ledger?! COME HERE!' },
    { zh: '十条命也不够老夫这把百年老扫把拍的！！', en: 'Ten lives won’t save you from the Boss broom!!' },
    { zh: '把全街摊主欺负了个遍，当我鱼市总管是摆设吗？！', en: 'Think you can bully my vendors and walk away?!' },
    { zh: '地面都在震，看看你还能往哪堵墙头躲！！', en: 'Ground is quaking—let us see you hide now!!' },
    { zh: '今天不把你抓进铁笼晒鱼干，我总管俩字倒着写！', en: 'I am turning your tail into a mop by sundown!' },
    { zh: '全员闪开！鱼市大总管亲自下场追捕啦！！', en: 'Stand back everyone! Head Boss taking over the chase!!' },
    { zh: '咬我十次鱼就想安稳退休？做梦！追到底！！', en: 'Steal from my market ten times? NEVER!' },
    { zh: '别让老夫抓到你后颈皮，抓到直接拎去绝育！', en: 'Wait till I grab that scruff—straight to the vet!' },
  ],
  boss_net: [
    { zh: '吃老夫一记覆盖全街的绝命大渔网！！', en: 'TAKE THIS FULL-ALLEY TITAN FISHNET!!' },
    { zh: '铺满整条马路！看你这次往墙上翻还是往死里钻！', en: 'No ground gap left—climb the wall or get netted!' },
    { zh: '天罗地网已拉开！想绕道只能紧贴墙根或者飞檐上墙！', en: 'Full-width trap thrown! Wall up or hug the edge!' },
    { zh: '网绳收紧！小贼猫今天插翅难飞啦！！', en: 'Nowhere to run! Snaring the bandit right now!' },
    { zh: '我这渔网专门针对高空起跳和贴街走位，接招吧！', en: 'Specially weighted net—dodge THIS one, Hajimi!' },
    { zh: '前面那片红圈全归我网兜管，有胆别上墙！', en: 'Everything inside the red ring is mine!' },
    { zh: '鱼贩的网算啥，看看总管特制的加宽重网！', en: 'Watch a real boss throw an alley-wide net!' },
    { zh: '一网打尽！连猫带鱼一块儿收进竹筐里！', en: 'One clean cast to bag the cat and the loot!' },
  ],
  boss_hit: [
    { zh: '可恶……又被这小东西踩中节拍白嫖一车鱼！！', en: 'Gah!! Banked ANOTHER haul right under my nose!!' },
    { zh: '气得我胡子都在冒白烟了！！血条怎么又掉一格？！', en: 'Steam blowing out my ears—another HP bar gone!!' },
    { zh: '停下！再送一趟鱼老子的年终奖就要清零啦！！', en: 'STOP! One more delivery and my bonus is zero!!' },
    { zh: '嘶——气煞老夫！老腰都要被这小猫气断了！', en: 'My blood pressure! This cat is unstoppable!' },
    { zh: '别嚣张！剩下几格血老子越追越快！！', en: 'Do not celebrate yet—I only get faster from here!!' },
    { zh: '可恶啊……满脸麻子都要气红了，不抓到你誓不罢休！', en: 'Shaking with rage—you are NOT clearing this market!' },
    { zh: '为什么它还能带着闪电从我头顶送鱼回去？！', en: 'How is it banking fish with lightning trails overhead?!' },
    { zh: '我的扫把！我的体面！全让这只偷鱼猫搅黄了！', en: 'My broom! My dignity! Ruined by a street cat!' },
  ],
  outrage_fever_fall: [
    { zh: '刹不住车啦！！一排兄弟叠罗汉扑街啦！！', en: 'CANNOT BRAKE!! HUMAN PILEUP DOWN THE ALLEY!!' },
    { zh: '天降小鱼干雨？！人仰马翻赔了夫人又折鱼！！', en: 'RAINING BONUS FISH?! WE WIPED OUT COMPLETELY!!' },
    { zh: '哎哟喂！刚才还贴脸呢怎么瞬间全街扑街摔地上了！', en: 'Oof!! Whole squad wiped out right at the wall base!!' },
    { zh: '谁踩到我的鞋带了？！十几个摊主摔成一锅粥！', en: 'Twelve vendors tangled in a heap on the street!!' },
    { zh: '这波引怪绝地翻墙太秀了，我们全成背景板了！', en: 'Juked the whole market at zero inches—we are doomed!' },
    { zh: '救命，我摔倒了头顶还在掉赏金小鱼！太侮辱猫贩了！', en: 'Flattened on the ground while bonus fish shower down!' },
    { zh: '刹车失灵！！一窝蜂冲进空气墙摔得七荤八素！', en: 'Brakes failed!! Full mob faceplant across the lane!' },
    { zh: '彻底服了！这就是菜市场传说级别的极限拉扯吗？！', en: 'Respect!! Peak street-legend kiting right there!!' },
  ],
};

export const TOTAL_BARK_LINES_COUNT: number = Object.values(VENDOR_BARK_BANK).reduce(
  (acc, list) => acc + list.length,
  0,
);

export function pickVendorBark(category: BarkCategory, rng: () => number = Math.random): BarkLine {
  const list = VENDOR_BARK_BANK[category];
  if (!list || list.length === 0) {
    return { zh: '抓贼猫啊！', en: 'Stop that cat!' };
  }
  const idx = Math.max(0, Math.min(list.length - 1, Math.floor(rng() * list.length)));
  return list[idx];
}

interface BarkInstance {
  active: boolean;
  el: HTMLDivElement;
  textEl: HTMLSpanElement;
  worldPos: THREE.Vector3;
  remaining: number;
  duration: number;
  tone: 'normal' | 'angry' | 'charm' | 'gold';
}

/**
 * 2D 投影漫画气泡层（复用至多 3 个 DOM 节点，带节流与零 GC，随 3D 世界坐标实时定位）：
 * - 严格挂载在 `#ui-stage` 的 `hud` 层；
 * - 超出视野或 HUD 处于纯净隐藏模式时自动隐藏。
 */
export class VendorBarkOverlay {
  private readonly pool: BarkInstance[] = [];
  private readonly projVec = new THREE.Vector3();
  private lastGlobalSpawnAt = -10;
  private readonly lastCatSpawnAt = new Map<BarkCategory, number>();
  private clockSec = 0;

  private ensurePool(): void {
    if (this.pool.length > 0) return;
    const hud = getUiStage().layer('hud');
    for (let i = 0; i < 3; i++) {
      const el = document.createElement('div');
      el.className = 'vendor-bark-bubble hidden';
      el.dataset.role = 'vendor-bark';
      const textEl = document.createElement('span');
      textEl.className = 'vendor-bark-text';
      el.appendChild(textEl);
      hud.appendChild(el);
      this.pool.push({
        active: false,
        el,
        textEl,
        worldPos: new THREE.Vector3(),
        remaining: 0,
        duration: 1.7,
        tone: 'normal',
      });
    }
  }

  trigger(
    category: BarkCategory,
    worldX: number,
    worldY: number,
    worldZ: number,
    opts?: {
      force?: boolean;
      cooldownSec?: number;
      durationSec?: number;
      tone?: 'normal' | 'angry' | 'charm' | 'gold';
    },
  ): boolean {
    const force = opts?.force ?? false;
    const catCooldown = opts?.cooldownSec ?? (category === 'boss_entry' || category === 'outrage_fever_fall' ? 0.4 : 2.1);
    const minGlobalGap = force ? 0.16 : 0.72;
    if (!force && this.clockSec - this.lastGlobalSpawnAt < minGlobalGap) {
      return false;
    }
    const prevCatAt = this.lastCatSpawnAt.get(category) ?? -100;
    if (!force && this.clockSec - prevCatAt < catCooldown) {
      return false;
    }

    this.ensurePool();
    let slot = this.pool.find((s) => !s.active);
    if (!slot) {
      // 若已满 3 个，优先顶替剩余寿命最短的一条，保持画面干净利落
      slot = this.pool.reduce((a, b) => (a.remaining < b.remaining ? a : b));
    }
    const line = pickVendorBark(category);
    const text = isEn() ? line.en : line.zh;
    const duration = opts?.durationSec ?? 1.85;
    const tone = opts?.tone ?? (category === 'charmer_daze' ? 'charm' : category === 'outrage_fever_fall' || category === 'steal_gold' ? 'gold' : category === 'boss_entry' || category === 'outrage_chase' ? 'angry' : 'normal');

    slot.active = true;
    slot.worldPos.set(worldX, worldY, worldZ);
    slot.duration = duration;
    slot.remaining = duration;
    slot.tone = tone;
    slot.textEl.textContent = text;
    slot.el.dataset.tone = tone;
    slot.el.classList.remove('hidden');
    this.lastGlobalSpawnAt = this.clockSec;
    this.lastCatSpawnAt.set(category, this.clockSec);
    return true;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, hiddenByMode: boolean): void {
    this.clockSec += Math.max(0, dt);
    if (this.pool.length === 0) return;
    const logical = getUiStage().logical;
    for (const slot of this.pool) {
      if (!slot.active) continue;
      slot.remaining -= dt;
      if (slot.remaining <= 0) {
        slot.active = false;
        slot.el.classList.add('hidden');
        continue;
      }
      if (hiddenByMode) {
        slot.el.classList.add('hidden');
        continue;
      }
      this.projVec.copy(slot.worldPos);
      this.projVec.y += 2.35;
      this.projVec.project(camera);
      if (this.projVec.z < -1 || this.projVec.z > 1) {
        slot.el.classList.add('hidden');
        continue;
      }
      const x = ((this.projVec.x + 1) * 0.5) * logical.logicW;
      const y = ((1 - this.projVec.y) * 0.5) * logical.logicH;
      if (x < 90 || x > logical.logicW - 90 || y < 80 || y > logical.logicH - 120) {
        slot.el.classList.add('hidden');
        continue;
      }
      slot.el.classList.remove('hidden');
      const alpha = slot.remaining < 0.28 ? Math.max(0, slot.remaining / 0.28) : 1;
      slot.el.style.left = `${Math.round(x)}px`;
      slot.el.style.top = `${Math.round(y)}px`;
      slot.el.style.opacity = alpha.toFixed(2);
    }
  }

  clear(): void {
    this.lastGlobalSpawnAt = -10;
    this.lastCatSpawnAt.clear();
    for (const slot of this.pool) {
      slot.active = false;
      slot.el.classList.add('hidden');
    }
  }

  dispose(): void {
    for (const slot of this.pool) {
      slot.el.remove();
    }
    this.pool.length = 0;
  }
}
