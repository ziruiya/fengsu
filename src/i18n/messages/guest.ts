import { defineMessages } from "../config";
import { formatGuestHoursText } from "@/lib/time/tokyo";
import type { BookingStatus } from "@/server/booking/kernel";

const standbyLabels = { ja: "今すぐ会える" };
/**
 * description 用の営業時間整形：客人端共通の formatGuestHoursText（30時間制の閉店時刻を「翌H:MM」にする）に委譲する。
 * 可視ページも同じ整形を使う（客人端に 28:00 等の 30 時間制表記を出さない）。冪等。
 */
const descriptionHours = (hours: string): string => formatGuestHoursText(hours);
const personsJa = (n: number) => `${n}名`;

/**
 * 客人端文案（日文为源；中文须与日文同构，缺键/多键编译失败）。
 * 业务数据（店名、業種、女孩名、コース名等）不在此翻译——那是店方录入的内容。
 */
export const guestMessages = defineMessages({
  ja: {
    layout: {
      brand: "テストグループ",
      devBadge: "開発環境・テストデータ",
      ageNotice: "18歳未満（高校生を含む）の方のご利用は固くお断りいたします。",
      loading: "読み込み中…",
      language: "言語",
    },
    ageGate: {
      title: "年齢確認",
      body1: "当サイトは18歳以上の方を対象としています。",
      body2: "18歳未満（高校生を含む）の方のご利用は固くお断りいたします。",
      enter: "ENTER（18歳以上）",
      exit: "EXIT",
    },
    nav: {
      shops: "店舗一覧",
      top: "トップ",
      girls: "女の子一覧",
      schedule: "出勤情報",
      price: "料金システム",
      info: "店舗情報",
      coupons: "クーポン",
      shopMenu: "店舗メニュー",
      breadcrumbs: "パンくずリスト",
      lookup: "ご予約の確認・キャンセル",
      dateSelect: "日付選択",
    },
    home: {
      title: (site: string) => `${site}｜店舗一覧`,
      description: "グループ各店舗の公式サイト。本日の出勤・料金・会員登録不要のネット予約。",
      siteDescription: (shop: string) => `${shop}の公式サイト。本日の出勤・料金・会員登録不要のネット予約。`,
      // SEO 着地批（2026-12-16、Gemini 方案＋対账裁决）：単店站首页的目标词是「一宮デリヘル」「一宮風俗」
      seoTitle: (shop: string) => `一宮デリヘル・一宮風俗｜${shop}【公式】`,
      seoDescription: (shop: string) =>
        `愛知県一宮市及び名古屋市全域へ派遣する18歳19歳専門のデリヘル「${shop}」【公式】。70分10,000円のお得なキャンペーン実施中！会員登録不要で今すぐお電話でのご予約が可能です。本日の出勤・料金もこちらからご確認いただけます。`,
      coverH1: (shop: string) => `一宮・名古屋対応のデリヘル｜${shop}`,
      intro: {
        heading: "一宮・名古屋対応の18歳19歳専門デリヘル",
        body: (shop: string) =>
          `「${shop}」は、18歳・19歳を中心に、若くて初々しい女の子が在籍するデリバリーヘルスです。一宮市を拠点に、名古屋市全域とその周辺エリアへお伺いします。会員登録は不要。初めての方も、まずはお気軽にお電話ください♪`,
        infoHeading: "営業情報と対応エリア",
        hours: "営業時間",
        phone: "電話番号",
        areas: "対応エリア",
        firstHeading: "初めての方へ（ご予約は3ステップ）",
        steps: (phone: string) => [
          "女の子一覧・出勤情報から、気になる女の子をお選びください。",
          `空き時間をご確認のうえ、お電話 ${phone} でご予約ください。`,
          "ご指定の場所（ご自宅・ホテル等）でお待ちください。ご予約後、店舗から確認のお電話をいたします。",
        ],
      },
      heading: "店舗一覧",
      coverTitle: "一宮・名古屋へ、初々しくて可愛い女の子がお伺いします♪ 初めての方も、まずはお気軽にお電話ください。",
      shopNavAria: "店舗へのリンク",
      // 画像 alt（SEO A7）：内容を正確に描写し、地名・店名は自然な範囲で。キーワードの詰め込み禁止。
      coverAlt: (shop: string) => `${shop}のトップ写真`,
      // 店舗別 SEO/導入文の上書き（豊田・三好店批 2026-12-17）：slug で引く。
      // 上書きが無い店舗は従来文案（一宮）のまま＝本番の表示は不変。
      overrides: {
        lovejewelry: {
          seoTitle: (shop: string) => `名古屋デリヘル・名古屋風俗｜${shop}`,
          seoDescription: (shop: string) =>
            `名古屋駅（名駅）周辺・名古屋市中村区、中区近郊へ派遣するデリヘル「${shop}」【公式】。通常コース60分20,000円から。会員登録不要で、お電話 090-3155-8666 でのご予約が可能です。本日の出勤・料金もこちらからご確認いただけます。`,
          coverH1: (shop: string) => `名古屋・名駅対応のデリヘル｜${shop}`,
          coverTitle: "名古屋駅（名駅）周辺へ、女の子がお伺いします♪ 初めての方も、まずはお気軽にお電話ください。",
          introHeading: "名古屋・名駅エリア対応のデリヘル",
          introBody: (shop: string) =>
            `「${shop}」は、名古屋駅周辺を中心に、名古屋市中村区・中区近郊へ派遣するデリヘル店です。在籍21名、本日の出勤・空き状況は出勤情報ページでご確認いただけます。会員登録は不要。初めての方も、まずはお気軽にお電話ください♪`,
        },
        yukihime: {
          seoTitle: (shop: string) => `岐阜デリヘル・岐阜風俗｜${shop}`,
          seoDescription: (shop: string) =>
            `岐阜県岐阜市・大垣市などへ派遣するデリヘル「${shop}」【公式】。最安60分10,000円、ホテル込みコースも人気です。会員登録不要で、お電話 080-9731-6966 でのご予約が可能です。本日の出勤・料金もこちらからご確認いただけます。`,
          coverH1: (shop: string) => `岐阜・大垣対応のデリヘル｜${shop}`,
          coverTitle: "岐阜市・大垣市へ、ハイレベルな女の子がお伺いします♪ 初めての方も、まずはお気軽にお電話ください。",
          introHeading: "岐阜発・ホテル込みコースが人気のデリヘル",
          introBody: (shop: string) =>
            `「${shop}」は、岐阜発のデリヘルです。20歳前後を中心に、学園系・巨乳系・スレンダー系・モデル系など、あらゆるタイプの女の子が揃っています。岐阜市・大垣市・各務原市などへ派遣いたします。会員登録は不要。初めての方も、まずはお気軽にお電話ください♪`,
        },
        nukihime: {
          seoTitle: (shop: string) => `豊田デリヘル・豊田風俗｜${shop}【公式】`,
          seoDescription: (shop: string) =>
            `愛知県豊田市・みよし市（三好）へ派遣する韓国・アジアン専門デリヘル「${shop}」【公式】。最安70分9,000円。会員登録不要で、お電話 090-8079-7711 でのご予約が可能です。本日の出勤・料金もこちらからご確認いただけます。`,
          coverH1: (shop: string) => `豊田・三好対応のデリヘル｜${shop}`,
          coverTitle: "豊田市・みよし市へ、アジアンビューティーな女の子がお伺いします♪ 初めての方も、まずはお気軽にお電話ください。",
          introHeading: "豊田・三好対応の韓国・アジアン専門デリヘル",
          introBody: (shop: string) =>
            `「${shop}」は、岡崎・豊田エリアで人気の韓国・アジアン娘専門のデリヘル店です。素人の女の子たちが多く在籍し、みな容姿端麗で抜群のスタイル！豊田市・みよし市を中心に派遣いたします。会員登録は不要。初めての方も、まずはお気軽にお電話ください♪`,
        },
      },
      shopPageLink: "店舗ページへ",
      empty: "公開中の店舗はありません。",
      byArea: "エリアから探す",
      byStation: "駅から探す",
    },
    shopList: {
      genre: "業種",
      area: "エリア",
      hours: "営業時間",
      todayCount: "本日出勤",
      persons: personsJa,
      standby: (n: number) => `${standbyLabels.ja} ${personsJa(n)}`,
      phone: "電話",
      priceFrom: "最安コース",
      areaFee: (city: string) => '交通費（' + city + '）',
      links: { girls: "女の子一覧", schedule: "出勤情報", price: "料金" },
    },
    area: {
      title: (pref: string, city: string) => `${pref}${city}の店舗一覧`,
      // SEO 復查 N1（2026-12-17）：一宮ハブ页だけ「店舗一覧」をやめ、エリア案内（当店案内を含む）口径にする。
      // 配下 delihel 页（業種ランディング：風俗・デリヘル）とは検索意図を分離する。
      ichinomiyaTitle: (pref: string, city: string, shops: string) => `${pref}${city}エリア案内｜${shops}`,
      ichinomiyaHeading: (city: string) => `${city}エリア案内と当店のご案内`,
      description: (pref: string, city: string, shops: string) =>
        `${pref}${city}エリアの店舗（${shops}）。本日の出勤人数・営業時間・料金・お電話でのご予約。`,
      crumb: (city: string) => `${city}エリア`,
      genreTitle: (city: string, genre: string) => `${city}の${genre}`,
      genreDescription: (pref: string, city: string, genre: string, shops: string) =>
        `${pref}${city}の${genre}（${shops}）。本日の出勤・料金・ネット予約。`,
      label: (pref: string, city: string) => `${pref}${city}`,
      resultCount: (n: number) => '全' + n + '件',
      byGenre: "業種で探す",
      stations: "駅から探す",
      landing: {
        // 地区关键词落地页（「＜地域＞ 風俗」「＜地域＞ デリヘル」）：title/H1 は両キーワードを含む
        title: (city: string, genre: string, shops: string) => `${city}の風俗・${genre}｜${shops}`,
        heading: (city: string, genre: string) => `${city}の風俗・${genre}`,
        // SEO 着地批（2026-12-16）：H1 は Gemini Q3 の「なら」型（title は現行模板維持＝対账裁决 8）
        seoHeading: (city: string, genre: string, shops: string) => `${city}で${genre}・風俗をお探しなら「${shops}」`,
        ichinomiya: {
          aboutHeading: (city: string, name: string) => `${city}全域へ派遣いたします｜${name}とは`,
          aboutBody: (city: string, genre: string, name: string) =>
            `${city}内のご自宅・マンション・ビジネスホテルなどへの出張派遣に対応する${genre}「${name}」です。18歳・19歳のキャストが在籍する、フレッシュさが強みの専門店です。`,
          areasHeading: "派遣エリア案内",
          priceHeading: "料金目安",
          priceBody: (yen: string) => `最安コースは${yen}〜です。コース料金・オプション・交通費の詳細は料金ページをご覧ください。`,
          priceLink: "料金ページを見る",
          flowHeading: "ご利用の流れ",
          steps: (phone: string) => [
            "女の子一覧・出勤情報から、気になる女の子をお選びください。",
            `空き時間をご確認のうえ、お電話 ${phone} でご予約ください。`,
            "ご指定の場所（ご自宅・ホテル等）でお待ちください。ご予約後、店舗から確認のお電話をいたします。",
          ],
          localGuideHeading: "一宮市内への派遣について",
          localGuide: [
            "尾張一宮駅は、JR東海道本線と名鉄名古屋本線・尾西線が乗り入れる一宮市の中心駅です。名古屋駅からはJR東海道本線の快速・新快速で約10分と近く、名古屋方面からお越しの方にもご利用いただきやすい立地です。駅周辺にはビジネスホテルが集まっており、出張やご旅行で一宮に滞在中の方からのご予約も多くいただいています。",
            "派遣先は、一宮市内のご自宅・マンションのほか、尾張一宮駅前や市内各所のホテルなどが中心です。駅前エリアへはお電話から最短で手配を進められますが、到着までの時間は派遣先の場所や交通事情によって前後します。ご予約の際におおよその到着目安をお伝えしますので、時間に余裕を持ってお電話ください。",
            "一宮市は真清田神社の門前町として知られ、駅の北側には商店街や飲食店が広がっています。市内でも場所によって道路の混み具合が変わるため、お急ぎの場合は早めのご連絡がおすすめです。初めての方も、女の子一覧・出勤情報で気になる女の子を確認してからお電話いただければ、空き状況をその場でご案内します。",
            "名古屋方面から車でお越しの場合は、名神高速道路・東海北陸自動車道の一宮インターチェンジや、名古屋高速16号一宮線の一宮東・一宮中入口が市内への玄関口です。高速道路を降りて市内各所へ向かうルートは、時間帯によって一般道より早く到着できる場合もあります。到着の目安は派遣先ごとに異なりますので、ご予約時にあわせてご確認ください。",
          ],
          faqHeading: "よくあるご質問",
          faqs: (phone: string) => [
            { q: "会員登録は必要ですか？", a: "いいえ、会員登録は不要です。お電話一本でご予約いただけます。" },
            { q: "どこへ派遣してもらえますか？", a: "一宮市内のご自宅やホテル等へ派遣いたします。対応エリアは本ページの「派遣エリア案内」をご覧ください。" },
            { q: "料金はいくらですか？", a: "コース料金は料金ページに掲載しています。交通費は派遣先のエリアにより異なりますので、料金ページとあわせてご確認ください。" },
            { q: "当日の予約はできますか？", a: `空き状況により当日でもご予約いただけます。本日の出勤情報をご確認のうえ、お電話（${phone}）でお問い合わせください。` },
            { q: "何歳から利用できますか？", a: "18歳以上の方のみご利用いただけます（高校生を含む18歳未満の方のご利用は固くお断りいたします）。" },
          ],
        },
        description: (pref: string, city: string, genre: string, shops: string) =>
          `${pref}${city}の風俗・${genre}なら${shops}。本日の出勤、料金、派遣エリア、会員登録不要・お電話でご予約いただけます。`,
        intro: (pref: string, city: string, genre: string, name: string, areas: string, hours: string) =>
          `${pref}${city}の${genre}「${name}」です。${areas}へ派遣いたします。営業時間 ${hours}。本日の出勤中の女の子は、お電話でそのままご予約いただけます。`,
        dispatchAreas: "派遣エリア",
        todayHeading: "本日の出勤",
        priceHeading: "料金",
        shopTop: "店舗トップ",
        reserve: "出勤情報・空き時間を見る",
      },
    },
    ichinomiyaGuide: {
      heading: "一宮市について",
      paragraphs: [
        "一宮市は愛知県の北西部に位置する中核市です。市名は、尾張国の一宮である真清田神社に由来するとされ、真清田神社は尾張一宮駅から北へ徒歩圏内にある、市を代表する神社です。古くから毛織物を中心とした繊維産業で栄えた「繊維のまち」として知られ、その歴史は市内の博物館などでも触れることができます。",
        "夏には日本三大七夕まつりの一つに数えられる「一宮七夕まつり」が、真清田神社周辺や本町商店街で開かれ、多くの人でにぎわいます。また、喫茶店で飲み物を注文するとトーストやゆで卵などが付く「モーニング」発祥の地の一つとしても知られ、市内にはモーニングを提供する喫茶店が数多くあります。",
        "木曽川沿いの138タワーパーク（国営木曽三川公園）は、高さ138メートルのツインアーチ138を望む一宮のランドマークで、休日のお出かけ先として親しまれています。当店は、こうした一宮市内全域と周辺エリアへ女の子を派遣しています。市内でのご利用はもちろん、名古屋方面への派遣にも対応していますので、詳しくはお電話でお問い合わせください。",
        "交通面では、JR東海道本線の尾張一宮駅と名鉄名古屋本線の名鉄一宮駅が市の中心駅で、名古屋駅まで電車で約10分という近さから、名古屋のベッドタウンとしての顔も持っています。市内には国道22号や国道41号などの幹線道路も通り、周辺市町との行き来が多い、尾張地方の拠点都市です。",
      ],
    },
    station: {
      title: (name: string, place: string) => `${name}周辺の店舗（${place}）`,
      description: (name: string, shops: string) => `${name}周辺の店舗（${shops}）。アクセス・本日の出勤・料金・ネット予約。`,
      around: (name: string) => `${name}周辺`,
      heading: (name: string) => `${name}周辺の店舗`,
      genreHeading: (name: string, genre: string) => `${name}の${genre}`,
      genreDescription: (name: string, genre: string, shops: string) =>
        `${name}周辺の${genre}（${shops}）。本日の出勤・料金・ネット予約。`,
      intro: (place: string, name: string, n: number) => `${place}・${name}からご利用いただける店舗です（${n}店）。`,
      access: "アクセス",
      walk: (name: string, min: number) => `${name}から徒歩${min}分`,
      dispatchable: (name: string) => `${name}周辺へ派遣可能`,
      byGenre: "業種で絞り込む",
      nearby: "近くの駅から探す",
    },
    shop: {
      strip: {
        today: (n: number) => `本日出勤 ${personsJa(n)}`,
        standby: standbyLabels.ja,
        working: (n: number) => `接客中 ${personsJa(n)}`,
      },
      topTitle: (name: string, city: string, genre: string) => `${name}（${city}・${genre}）`,
      topDescription: (pref: string, city: string, genre: string, name: string) =>
        `${pref}${city}の${genre}「${name}」の公式サイト。本日の出勤、料金システム、ネット予約（会員登録不要）。`,
      sectionTitle: (section: string, name: string, city: string, genre: string) => `${section}｜${name}（${city}・${genre}）`,
      // SEO 着地批（2026-12-16）：店舗页・各セクション页の title/description/H1 完成稿（Gemini Q2/Q3、対账裁决で調整）
      seoTitle: (name: string, city: string, genre: string, areaLabel: string) => `${city}${genre}店舗情報｜${name}（${areaLabel}・名古屋）`,
      seoDescription: (city: string, genre: string, name: string, hours: string) =>
        `${city}・名古屋市全域に対応する「${name}」の${genre}店舗詳細ページ。営業時間（${descriptionHours(hours)}）、電話番号、派遣エリアのご案内はこちら。今すぐお気軽にお電話ください。`,
      seoHeading: (city: string, genre: string, name: string) => `${city}${genre}店舗情報｜${name}`,
      girlsSeoTitle: (name: string, city: string, genre: string) => `在籍女の子一覧｜${city}${genre}・${name}`,
      couponsSeoTitle: (name: string, city: string) => `${city}のクーポン｜${name}`,
      girlsSeoDescription: (name: string, city: string) =>
        `${city}・名古屋エリアに派遣中！18歳・19歳のフレッシュな女の子が多数在籍する「${name}」の女性一覧ページです。お好みのタイプの女の子を見つけて今すぐお電話ください。`,
      scheduleSeoTitle: (name: string, city: string, genre: string) => `本日の出勤情報｜${city}${genre}・${name}`,
      scheduleSeoDescription: (name: string, city: string) =>
        `「${name}」の出勤スケジュール。本日${city}や名古屋市周辺で遊べる女の子の情報を随時更新中！会員登録不要で今すぐお電話にてご予約いただけます。`,
      priceSeoTitle: (name: string, city: string, genre: string) => `料金システム・キャンペーン｜${city}${genre} ${name}`,
      priceSeoDescription: (name: string, city: string) =>
        `${city}のデリヘル「${name}」の料金プランとキャンペーン情報。70分10,000円のお得なコースをはじめ、各種コース料金を分かりやすく掲載しています。`,
      infoSeoTitle: (name: string, city: string, genre: string) => `ご利用ガイド・予約方法｜${city}${genre} ${name}`,
      infoSeoDescription: (name: string, phone: string) =>
        `一宮・名古屋エリアのデリヘル「${name}」のご利用の流れ。会員登録不要で、お電話（${phone}）一本で簡単にご予約いただけます。初心者の方も安心してご利用ください。`,
      girlsDescription: (name: string, city: string) => `${name}（${city}）の在籍・出勤中の女の子一覧。次回のご案内可能時刻と基本料金を掲載。`,
      scheduleDescription: (name: string, city: string) =>
        `${name}（${city}）の7日間の出勤情報と30分ごとの空き状況。空いている時間からそのままネット予約できます。`,
      priceDescription: (name: string, city: string) =>
        `${name}（${city}）の料金システム。コース料金・指名料・オプション・延長料金。ネット予約の合計金額と同じ料金表です。`,
      infoDescription: (name: string, address: boolean) => `${name}の営業時間・電話番号・${address ? "所在地" : "派遣エリア"}。`,
      webStopped: "現在ネット予約の受付を停止しています。お電話でお問い合わせください。",
      // 店舗別セクション SEO の上書き（豊田・三好店批 2026-12-17、slug で引く；無ければ従来文案）
      overrides: {
        lovejewelry: {
          seoDescription: (city: string, genre: string, name: string, hours: string) =>
            `${city}・名駅エリアに対応する「${name}」の${genre}店舗詳細ページ。営業時間（${descriptionHours(hours)}）、電話番号、派遣エリアのご案内はこちら。今すぐお気軽にお電話ください。`,
          girlsSeoDescription: (name: string, city: string) =>
            `${city}・名駅エリアに派遣中！女の子が多数在籍する「${name}」の女性一覧ページです。お好みのタイプの女の子を見つけて今すぐお電話ください。`,
          scheduleSeoDescription: (name: string, city: string) =>
            `「${name}」の出勤スケジュール。本日${city}や名駅周辺で遊べる女の子の情報を随時更新中！会員登録不要で今すぐお電話にてご予約いただけます。`,
          priceSeoDescription: (name: string, city: string) =>
            `${city}のデリヘル「${name}」の料金プラン情報。60分20,000円の通常コースをはじめ、各種コース料金を分かりやすく掲載しています。`,
          infoSeoDescription: (name: string, phone: string) =>
            `名古屋・名駅エリアのデリヘル「${name}」のご利用の流れ。会員登録不要で、お電話（${phone}）一本で簡単にご予約いただけます。初心者の方も安心してご利用ください。`,
        },
        yukihime: {
          seoDescription: (city: string, genre: string, name: string, hours: string) =>
            `${city}・大垣市に対応する「${name}」の${genre}店舗詳細ページ。営業時間（${descriptionHours(hours)}）、電話番号、派遣エリアのご案内はこちら。今すぐお気軽にお電話ください。`,
          girlsSeoDescription: (name: string, city: string) =>
            `「${name}」の女性一覧ページです。${city}・大垣エリアに派遣中！ハイレベルな女の子が多数在籍しています。お好みのタイプの女の子を見つけて今すぐお電話ください。`,
          scheduleSeoDescription: (name: string, city: string) =>
            `「${name}」の出勤スケジュール。本日${city}や大垣市周辺で遊べる女の子の情報を随時更新中！会員登録不要で今すぐお電話にてご予約いただけます。`,
          priceSeoDescription: (name: string, city: string) =>
            `${city}のデリヘル「${name}」の料金プラン情報。60分10,000円の基本コースをはじめ、ホテル込みコースなど各種コース料金を分かりやすく掲載しています。`,
          infoSeoDescription: (name: string, phone: string) =>
            `岐阜・大垣エリアのデリヘル「${name}」のご利用の流れ。会員登録不要で、お電話（${phone}）一本で簡単にご予約いただけます。初心者の方も安心してご利用ください。`,
        },
        nukihime: {
          seoDescription: (city: string, genre: string, name: string, hours: string) =>
            `${city}・みよし市に対応する「${name}」の${genre}店舗詳細ページ。営業時間（${descriptionHours(hours)}）、電話番号、派遣エリアのご案内はこちら。今すぐお気軽にお電話ください。`,
          girlsSeoDescription: (name: string, city: string) =>
            `${city}・みよし市エリアに派遣中！アジアンビューティーな女の子が多数在籍する「${name}」の女性一覧ページです。お好みのタイプの女の子を見つけて今すぐお電話ください。`,
          scheduleSeoDescription: (name: string, city: string) =>
            `「${name}」の出勤スケジュール。本日${city}やみよし市周辺で遊べる女の子の情報を随時更新中！会員登録不要で今すぐお電話にてご予約いただけます。`,
          priceSeoDescription: (name: string, city: string) =>
            `${city}のデリヘル「${name}」の料金プラン情報。70分9,000円のヌキ姫コースをはじめ、各種コース料金を分かりやすく掲載しています。`,
          infoSeoDescription: (name: string, phone: string) =>
            `豊田・三好エリアのデリヘル「${name}」のご利用の流れ。会員登録不要で、お電話（${phone}）一本で簡単にご予約いただけます。初心者の方も安心してご利用ください。`,
        },
      },
      topHeading: (name: string) => `${name} トップ`,
      today: (n: number) => `本日の出勤（${n}名）`,
      todayEmpty: "本日の出勤予定はありません。",
      seeSchedule: "7日間の出勤情報・空き時間を見る",
      priceExcerpt: "料金（抜粋）",
      ranking: { heading: "人気ランキング", count: (n: number) => `${n}件` },
      priceDetail: "料金システムの詳細",
      pricePreparing: "料金は準備中です。",
      conceptHeading: "コンセプト",
      conceptAlt: (shop: string, city: string) => `${city}の${shop}コンセプト写真`,
      heroAlt: (shop: string, city: string, genre: string) => `${city}・${genre}「${shop}」の店舗写真`,
      pickupHeading: "店長おすすめ",
      couponHeading: "クーポン",
      couponSeeConditions: "クーポンの条件・受け取り方を見る",
      newsHeading: "お知らせ",
      holiday: "定休日",
      infoBar: {
        heading: "店舗の基本情報",
        cheapest: "最安料金",
        hours: "営業時間",
        noHoliday: "年中無休",
        area: "派遣エリア",
        areaMore: " ほか",
        phoneCta: "電話で予約・空き確認",
        courseFrom: (min: number, yen: string) => `${min}分 ${yen}〜`,
      },
      // 内部リンク（SEO A11）：アンカーテキストは行き先が分かる記述型。「こちら」「詳細」単独は使わない。
      relatedHeading: "関連ページ",
      related: {
        girls: (shop: string) => `${shop}の女の子一覧`,
        schedule: (shop: string) => `${shop}の出勤情報・空き状況`,
        price: (shop: string) => `${shop}の料金システム`,
        coupons: (shop: string) => `${shop}のクーポン`,
        info: (shop: string) => `${shop}の店舗情報・ご利用ガイド`,
        girlSchedule: (name: string) => `${name}の出勤情報`,
        girlPrice: (name: string, shop: string) => `${name}の料金（${shop}）`,
      },
      heroDispatch: "出張派遣",
      admissionFee: "入会金",
      courseMinutes: (n: number) => `${n}分`,
      infoHeading: "店舗情報",
      infoDetail: "店舗情報の詳細",
      name: "店名",
      genre: "業種",
      hours: "営業時間",
      phone: "電話",
      address: "住所",
      dispatchArea: "派遣エリア",
      preparing: "準備中",
      nearestStation: "最寄り駅",
      dispatchStation: "派遣可能駅",
      walkMinutes: (n: number) => `（徒歩${n}分）`,
      area: "エリア",
      areaLink: (pref: string, city: string) => `${pref}${city}の店舗`,
      girlsHeading: (name: string, city: string, genre: string, n: number) => `${city}の${genre}「${name}」の女の子一覧（${n}名）`,
      girlsEmpty: "在籍情報は準備中です。",
      girlsNote: "基本料金＝最安コース＋指名料（特別指名料を含む）。",
      scheduleHeading: "出勤情報・空き状況",
      dayAvailability: (date: string) => `${date}の空き状況`,
      webClosedNow: "ただいまネット予約の受付時間外です（お店から確認のお電話ができる時間のみ受付）。空き時間は TEL 表示になります。",
      weekBoard: "7日間の出勤表",
    },
    available: {
      title: (name: string) => `ご予約可能な女の子｜${name}`,
      heading: (when: string) => `${when}〜 ご予約可能な女の子`,
      none: "申し訳ありません。この時間はご予約可能な女の子がいなくなりました。",
      back: "空き状況に戻る",
      free: "フリー（女の子おまかせ）で予約する",
      choose: "この子で予約する",
    },
    cast: {
      title: (stage: string, age: number, shop: string, city: string, genre: string) => `${stage}（${age}）｜${shop}（${city}・${genre}）`,
      description: (shop: string, stage: string, age: number, copy: string) =>
        typeof copy === "string" && copy.trim()
          ? `${shop}の${stage}（${age}歳）のプロフィール・出勤予定・空き時間。${copy}`.trim()
          : `${shop}に在籍する${stage}（${age}歳）のプロフィール・写真・出勤情報はこちら。会員登録不要、お電話一本で今すぐご予約いただけます。`,
      home: "所属：",
      profile: "プロフィール",
      age: "年齢",
      ageValue: (n: number) => `${n}歳`,
      height: "身長",
      sizes: "スリーサイズ",
      availability: "空き時間",
      availabilityNote: (date: string) => `${date}の空き状況です。○を押すと、その日時でお電話いただけます♪`,
      schedule: "出勤予定（店舗別）",
      shopComment: "店長コメント",
      appeal: "アピールコメント",
      price: "料金",
      priceAt: (shop: string) => `${shop}で出勤の場合`,
      noShift: "この日の出勤予定はありません。",
      nextAt: (time: string, shop: string) => `次回 ${time}〜（${shop}）`,
      closedToday: "本日の受付終了",
      photos: "写真",
      photoAlt: (name: string, n: number) => `${name}の写真 ${n}`,
      galleryClose: "閉じる",
      galleryPrev: "前の写真",
      galleryNext: "次の写真",
      galleryCount: (n: number, total: number) => `${n} / ${total}`,
    },
    badge: {
      newcomer: "新人",
      /** 「工作中」的前台文案（需求方要求显性显示，文案可调） */
      working: "ご案内中",
      next: (time: string) => `次回 ${time}〜`,
      tel: "お電話でお問い合わせ",
      closed: "受付終了",
      nextDay: (date: string) => `次回出勤 ${date}`,
      noPlan: "出勤予定なし",
      fromPrice: (yen: string) => `基本料金 ${yen}〜`,
    },
    timetable: {
      shopLegend: "◎ 4名以上 ／ ○ 2〜3名 ／ △ 1名 ご予約可能 ／ TEL お電話でお問い合わせ ／ - 受付不可",
      castLegend: "○ ご予約可能 ／ TEL お電話でお問い合わせ ／ - 受付不可（ご予約済み・時間外など）",
      slotOpen: (time: string) => `${time} ご予約可能`,
      slotTel: (time: string) => `${time} お電話でお問い合わせ`,
      slotNone: (time: string) => `${time} 受付不可`,
      shopOpenSr: (n: number) => `空き${n}名・空いている女の子を見る`,
      castOpenSr: "予約可能・予約へ進む",
      closedSr: "受付不可",
    },
    price: {
      basicCaption: "基本料金",
      basicIntro: "ご予約の合計は、コース料金に指名料・特別指名料を加えた金額です。時間帯料金・オプション・交通費は別途となります（いずれも税込表示）。",
      areaProvisional: "交通費はエリアにより異なります。正確な金額はご予約時にご案内いたしますので、まずはお気軽にお問い合わせください。",
      campaignNote: "通常60分コースと同じ料金で、10分長くお楽しみいただけるお得なコースです",
      admissionLabel: "入会金",
      courseCaption: "コース料金",
      nominationCaption: "指名料（特別指名料は各キャストのページに記載）",
      surchargeCaption: "時間帯料金（開始時刻で判定）",
      extensionCaption: "延長",
      extension: (min: number) => `延長${min}分`,
      optionCaption: "オプション",
      includedFrom: (min: number) => `（${min}分以上のコースは無料）`,
      free: "無料",
      areaCaption: "交通費",
      admission: (yen: string) => `入会金（初回のみ）：${yen}`,
      version: (v: number) => `料金版 v${v}（税込）`,
      course: "コース",
      castNote: (v: number) => `表示はコース料金に指名料・特別指名料を加えた合計です（時間帯料金・オプション・交通費は別途）。料金版 v${v}（税込）`,
      dayKind: { all: "毎日", weekday: "平日", weekend_holiday: "土日祝" },
    },
    reserve: {
      title: "ネット予約",
      heading: "ネット予約（会員登録不要）",
      steps: ["日時", "コース", "指名・オプション", "お客様情報", "確認"],
      stepsLabel: "予約の手順",
      total: "合計（税込）",
      calculating: "計算中",
      backToTimetable: "空き状況に戻る",
      step1: "1. 日時",
      free: "フリー（女の子おまかせ）",
      freeShort: "フリー（おまかせ）",
      changeDate: "日時を選び直す",
      step2: "2. コースを選択",
      minutes: (n: number) => `${n}分`,
      notFromHere: "この時間からは不可",
      extension: "延長",
      noExtension: "延長なし",
      extensionOption: (min: number, yen: string) => `延長${min}分（+${yen}）`,
      coursePriceNote: "表示のコース料金はフリーの場合です。指名料は次の手順で選びます。",
      step3: "3. 指名・オプションを選択",
      nominationKind: "指名の種類",
      castFeeNote: "特別指名料がある女の子は、指名料に含めて表示しています。",
      options: "オプション（複数選択可）",
      included: "コース込み",
      area: "派遣エリア（必須）",
      areaShort: "派遣エリア",
      chooseArea: "選択してください",
      areaFee: (yen: string) => `（交通費 ${yen}）`,
      areaNote: (shop: string) => `交通費は${shop}の料金表で計算します。`,
      firstVisit: (yen: string) => `当店のご利用は初めて（入会金 ${yen}）`,
      step4: "4. お客様情報",
      phone: "電話番号",
      required: "必須",
      phoneHelp: "ご予約確認のため、お店からこの番号へお電話します。",
      phoneInvalid: "電話番号を正しく入力してください（例：090-1234-5678）。",
      invalidInput: "入力内容を確認してください。",
      name: "お名前（ニックネーム可）",
      note: "備考（ご希望の折り返し時間帯など）",
      step5: "5. ご予約内容の確認",
      when: "日時",
      arrivalWhen: "到着希望日時",
      venue: "派遣先",
      venueKinds: { hotel: "ホテル", home: "ご自宅", other: "その他" },
      venueName: "ホテル名・施設名",
      venueAddress: "住所",
      shop: "店舗",
      girl: "女の子",
      flowTitle: "ご予約の流れ・キャンセルについて",
      flow: (phone: string, hold: number) =>
        `送信すると仮予約となります。お店（${phone}）から確認のお電話をし、内容を確認できた時点で予約確定です。送信から${hold}分以内（開始が近い場合はそれより前）に確認が取れない場合、仮予約は自動的に無効になります。`,
      submit: "この内容で仮予約する",
      submitting: "送信中…",
      back: "戻る",
      next: "次へ",
    },
    complete: {
      title: "仮予約を受け付けました",
      bookingNo: "予約番号",
      keepNote: "照会・キャンセルには予約番号と電話番号の下4桁が必要です。控えておいてください。",
      status: "状態",
      booking: "ご予約",
      deadline: "確認期限",
      until: (t: string) => `${t} まで`,
      shopPhone: "お店の電話",
      notice: (phone: string) =>
        `まだ予約は確定していません。${phone} からご予約確認のお電話をしますので、出られるようにお待ちください。確認期限までにお電話がつながらない場合、仮予約は自動的に無効になります。`,
      toLookup: "ご予約の確認・キャンセルはこちら（会員登録不要）",
      none: "表示できるご予約がありません。",
      lookupByNo: "予約番号で照会する",
    },
    lookup: {
      title: "ご予約の確認・キャンセル",
      ownHeading: "この端末でのご予約",
      formHeading: "予約番号で照会",
      bookingNo: "予約番号",
      last4: "電話番号の下4桁",
      submit: "照会する",
      processing: "処理中…",
      cancel: "このご予約をキャンセルする",
      cancelled: "キャンセルしました。",
      phone: "電話番号",
      lateNote: (phone: string) => `開始が近いため、キャンセル・変更はお店（${phone}）へお電話ください。`,
      inputError: "予約番号（例：1024-7391）と電話番号の下4桁を入力してください。",
    },
    status: {
      hold_awaiting_call: "仮予約（お店からの確認電話をお待ちください）",
      calling: "仮予約（お店から確認のお電話中です）",
      confirmed: "予約確定",
      dispatched: "ご案内中",
      in_service: "ご案内中",
      completed: "ご利用済み",
      expired_no_contact: "受付期限切れ（確認のお電話がつながりませんでした）",
      expired_store_unhandled: "受付期限切れ（お店から確認できませんでした）",
      invalid_number: "無効（お電話番号を確認できませんでした）",
      cancelled_by_customer: "キャンセル済み",
      cancelled_by_store: "お店の都合によりキャンセル",
      rejected: "ご予約をお受けできませんでした",
      no_show: "無断キャンセル",
    } satisfies Record<BookingStatus, string> as Record<BookingStatus, string>,
    cancelRule: (min: number) =>
      `仮予約はお店からの確認前ならいつでもキャンセルできます。予約確定後は、ご予約開始の${min}分前までこのサイトからキャンセルできます。それ以降のキャンセル・変更はお電話でご連絡ください。`,
    errors: {
      draft: {
        too_far: "店舗の先行予約受付期間を超えています。",
        shop_not_found: "店舗が見つかりません。",
        cast_not_found: "女の子が見つかりません。",
        bad_start: "ご予約の日時が正しくありません。時間表から選び直してください。",
        no_price: "現在ネット予約を受け付けていません。お電話でお問い合わせください。",
        slot_unavailable: "申し訳ありません。その時間はネット予約できなくなりました。時間表から別の時間をお選びください。",
      },
      booking: {
        slot_taken: "申し訳ありません。その時間はたった今ほかのご予約で埋まりました。別の時間をお選びください。",
        shift_changed: "出勤予定が変更されたため、その時間はご予約いただけません。",
        cast_paused: "ただいまこの女の子はご予約を受け付けていません。別の女の子・時間をお選びください。",
        web_closed: "現在ネット予約の受付を停止しています。お電話でお問い合わせください。",
        too_soon: "開始時刻が近いためネット予約できません。お電話でお問い合わせください。",
        too_far: "店舗の先行予約受付期間を超えています。",
        no_callback_window: "確認のお電話をする時間が取れないため、ネット予約できません。お電話でお問い合わせください。",
        no_staff_on_duty: "ただいまネット予約の受付時間外です。お電話でお問い合わせください。",
        area_not_in_shop: "派遣エリアを選び直してください。",
        other: "ご予約を受け付けできませんでした。お電話でお問い合わせください。",
      },
      pricing: "料金を計算できませんでした。選択内容をご確認ください。",
      chooseCourse: "コースを選択してください。",
      renominate: "指名の種類を選び直してください。",
      chooseArea: "派遣エリアを選択してください。",
      chooseVenue: "派遣先の種別を選択してください。",
      venueNameRequired: "ホテル名を入力してください。",
      venueAddressRequired: "派遣先の住所を入力してください。",
      areaNotAllowed: "派遣エリアは選択できません。",
      courseTooLong: "この時間からはそのコース（延長）をご予約いただけません。短いコースか別の時間をお選びください。",
      notFound: "ご予約が見つかりません。予約番号と電話番号の下4桁をご確認ください。",
      locked: "入力の誤りが続いたため、しばらく照会できません。お急ぎの場合はお店へお電話ください。",
      tooLateToCancel: (phone: string) =>
        `ご予約開始の直前のため、このサイトからはキャンセルできません。お手数ですがお店（${phone}）へお電話ください。`,
      notCancellable: "このご予約はキャンセルできる状態ではありません。",
      tooManyHolds: "この電話番号で確認待ちのご予約がすでにあります。お店からの確認電話をお待ちいただくか、お店へ直接お電話ください。",
      tooManySubmits: "短時間に多くのご予約操作がありました。しばらくしてから、またはお電話でお試しください。",
    },
  },
});
