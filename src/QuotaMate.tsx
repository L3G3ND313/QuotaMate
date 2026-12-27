import { Setup, Pair } from "./Setup";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Gauge,
  Monitor,
  History,
  Wallet,
  Boxes,
  Timer,
  Scale,
  HelpCircle,
  RefreshCw,
  Target,
  FileBarChart,
  Settings,
  HeartPulse,
  FolderSearch,
  Sun,
  Moon,
} from "lucide-react";
import "@fontsource-variable/vazirmatn";
import "./quota.css";
const tabs = [
  "نمای کلی",
  "دستگاه‌ها",
  "تاریخچه",
  "بودجهٔ شخصی",
  "مصرف مدل‌ها",
  "پنجره‌های سهمیه",
  "جزئیات برآورد",
  "مصرف نامعلوم",
  "همگام‌سازی",
  "سنجش دقت",
  "گزارش‌ها",
  "تنظیمات",
  "عیب‌یابی",
  "بازیابی تاریخچه",
];
const icons = [
  Gauge,
  Monitor,
  History,
  Wallet,
  Boxes,
  Timer,
  Scale,
  HelpCircle,
  RefreshCw,
  Target,
  FileBarChart,
  Settings,
  HeartPulse,
  FolderSearch,
];
const names = ["MohammadHossein", "Arsham"];
const pct = (v: number) =>
  Number.isFinite(v)
    ? (v / 100).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "٪"
    : "—";
const interval = (pair?: number[]) =>
  pair ? pct(pair[0]) + " تا " + pct(pair[1]) : "نامشخص";
const num = (n: number) =>
  Number.isFinite(n) ? n.toLocaleString("en-US") : "—";
let zone = "Asia/Tehran";
const date = (v: number) =>
  v
    ? new Intl.DateTimeFormat("fa-IR-u-nu-latn", {
        timeZone: zone,
        dateStyle: "short",
        timeStyle: "short",
      }).format(v)
    : "—";
function grid(headers: string, rows: any[][]) {
  return (
    <section className="scroll">
      {!rows.length ? (
        "هنوز داده‌ای ثبت نشده است"
      ) : (
        <table>
          <thead>
            <tr>
              {headers.split("|").map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => (
                  <td key={j}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
function App() {
  const [wizard, setWizard] = useState<boolean | null>(null),
    [tab, go] = useState(0),
    [s, set] = useState<any>(),
    [key, pick] = useState(""),
    [msg, say] = useState(""),
    [light, toggle] = useState(localStorage.light === "true"),
    [progress, setProgress] = useState<any>(null);
  async function call(cmd: string, args?: any) {
    if (["scan", "watch", "backupFolder"].includes(cmd))
      setProgress({ done: 0, total: 0 });
    const res = await (window as any).quota.call(cmd, args);
    if (cmd === "state") {
      if (res.ok) set(res.value);
      else say("خطای خواندن وضعیت");
      return;
    }
    if (["scan", "watch", "backupFolder"].includes(cmd)) setProgress(null);
    say(
      res.ok
        ? cmd === "invite"
          ? "کد دعوت ساخته شد"
          : res.value || "درخواست پایان یافت"
        : res.error ||
            "عملیات لغو شد یا ناموفق بود. مسیر انتخابی، حساب و قالب داده را بررسی کنید.",
    );
    await call("state");
    return res.ok ? (res.value ?? true) : false;
  }
  useEffect(() => {
    const clean = (window as any).quota.progress(setProgress);
    call("state");
    const timer = setInterval(() => {
      if (!document.hidden) call("state");
    }, 10000);
    return () => {
      clean();
      clearInterval(timer);
    };
  }, []);
  if (!s) return <main>{msg || "در حال آماده‌سازی…"}</main>;
  zone = s.config.zone || "Asia/Tehran";
  const w = s.windows.find((v: any) => v.k === key) || s.windows[0],
    now = Date.now();
  const action = (title: string, cmd: string, args?: any) => (
    <button title={title} onClick={() => call(cmd, args)}>
      {title}
    </button>
  );
  const online = s.devices.filter((x: any) => now - x.seen < 100000).length;
  const days = Object.entries(s.days).slice(-14) as [string, number][];
  const peak = Math.max(1, ...days.map((d) => d[1]));
  const history = grid(
    "زمان تهران|مدل|اختلاف توکن|شمارنده|وضعیت",
    s.events
      .slice(0, tab ? 100 : 6)
      .map((e: any) => [date(e.t), e.m, num(e.d?.[0]), num(e.a[0]), e.quality]),
  );
  const selector = (
    <select
      aria-label="پنجره"
      value={w?.k || ""}
      onChange={(e) => pick(e.target.value)}
    >
      {s.windows.length ? (
        s.windows.map((v: any) => <option key={v.k}>{v.k}</option>)
      ) : (
        <option>پنجره‌ای دریافت نشده</option>
      )}
    </select>
  );
  const local = s.local.views[w?.k],
    personal = local?.p,
    limit = local?.limit ?? s.config.blue ?? 5000;
  const warnings = (
    <>
      {local?.limited && (
        <p className="orange">
          ماندهٔ واقعی حساب کمتر از بودجهٔ شخصی است. بودجه نزد ارائه‌دهنده سهمیه
          رزرو نمی‌کند.
        </p>
      )}
      {local?.conflict && (
        <strong>
          برآورد دستگاه بیشتر از مصرف رسمی است. ناسازگاری در شواهد ثبت شد.
        </strong>
      )}
      {local?.stale && <strong>آخرین نمونه قدیمی است.</strong>}
    </>
  );
  const budgets = (
    <>
      <div className="metrics">
        <section>
          مصرف تخمینی این دستگاه
          <h2 className="blue">
            {local?.estimate == null
              ? interval(local?.bounds?.local)
              : pct(local.estimate)}
          </h2>
          <small>
            {local?.method} • پوشش وزنی رخدادها {pct(local?.coverage)} (
            {local?.matched} از {local?.totalEvents})
          </small>
          {local?.estimate != null && (
            <p>بازهٔ ممکن {interval(local.bounds.local)}</p>
          )}
          {local?.limitedRange ? (
            <p>
              فقط رخدادهای ثبت‌شده، با فرض تأخیر حداکثر{" "}
              {3 * s.config.period + 5} ثانیه و گرد کردن درصد. سوابق گمشده خارج
              از این کران‌اند.
            </p>
          ) : (
            <p>حدود حساب به تنهایی سهم دستگاه را مشخص نمی‌کنند.</p>
          )}
          <small>{local?.confidence || "شواهد ناکافی"}</small>
        </section>
        <section>
          بودجه شخصی من<h2 className="purple">{pct(limit)}</h2>
          {personal ? (
            <progress max="10000" value={personal.utilization} />
          ) : (
            <small>در انتظار برآورد معتبر</small>
          )}
        </section>
        <section>
          بودجه شخصی باقی‌مانده
          <h2>
            {personal ? pct(personal.left) : interval(local?.bounds?.left)}
          </h2>
          {local?.bounds?.left[0] < 0 && !personal && (
            <strong>احتمال عبور از بودجه</strong>
          )}
          <small>استفاده {pct(personal?.utilization)}</small>
          {personal?.over > 0 && (
            <strong> اضافه‌مصرف {pct(personal.over)}</strong>
          )}
        </section>
        <section>
          سایر مصرف‌ها و مصرف نامشخص
          <h2 className="orange">
            {local?.residual == null
              ? interval(local?.bounds?.other)
              : pct(local.residual)}
          </h2>
          <small>اختلاف حساب و برآورد محلی</small>
        </section>
      </div>
      {warnings}
    </>
  );
  const notice = (
    <p>
      مصرف Work، مرورگر و فضای ابری ممکن است از همان سهمیه کم شود. تفکیک رسمی به
      دستگاه در دسترس نیست. برآوردها فقط برای بودجهٔ داخلی هستند.
    </p>
  );
  const reports = grid(
    "زمان|فایل|پردازش|معتبر|تکراری|خراب|ناقص|پشتیبانی‌نشده|مبنا|توکن|نمونه|شکاف|آغاز|پایان",
    s.reports.map((r: any) => [
      date(r.t),
      r.files,
      r.processed,
      r.valid,
      r.duplicates,
      r.invalid,
      r.partial,
      r.unsupported,
      r.baseline,
      r.tokens,
      r.samples,
      r.gaps,
      date(r.first),
      date(r.end),
    ]),
  );
  const form = (label: string, body: any, submit: (v: any) => any) => (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      {body}
      <button>{label}</button>
    </form>
  );
  return (
    <div className={light ? "light shell" : "shell"}>
      <aside>
        <h2 className="brand-wordmark" dir="ltr">
          <img src="./quotamate-symbol.svg" alt="" aria-hidden="true" />
          <span>QuotaMate</span>
        </h2>
        {tabs.map((t, i) => {
          if ([1, 8].includes(i)) return null;
          const Icon = icons[i];
          return (
            <button
              key={i}
              title={t}
              aria-current={i === tab}
              onClick={() => {
                go(i);
                say("");
              }}
            >
              <Icon size={18} />
              {t}
            </button>
          );
        })}
      </aside>
      <main>
        <header>
          <div>
            <small>
              فضای حساب • <bdi>{s.scope}</bdi>
            </small>
            <h1>
              {tabs[tab]}
              {tab === 0 && s.config.name ? (
                <small> • {s.config.name}</small>
              ) : null}
            </h1>
          </div>
          <div>
            <button onClick={() => setWizard(true)}>راه‌اندازی</button>
            {selector}
            <button
              aria-label="تغییر پوسته"
              title="تغییر پوسته"
              onClick={() => {
                localStorage.light = String(!light);
                toggle(!light);
              }}
            >
              {light ? <Moon /> : <Sun />}
            </button>
          </div>
        </header>
        {progress && (
          <section role="status">
            بررسی تاریخچه • {progress.done} از {progress.total} فایل{" "}
            <progress max={progress.total || 1} value={progress.done} />
            {action("لغو بازیابی", "cancel")}
          </section>
        )}
        {[0, 2, 4].includes(tab) && (
          <details className="range">
            <summary>
              بازهٔ گزارش توکن •{" "}
              {s.filter?.mode && s.filter.mode !== "all"
                ? "انتخابی"
                : "همهٔ تاریخچه"}
            </summary>
            {form(
              "اعمال بازه",
              <>
                <select name="mode" defaultValue={s.filter?.mode || "all"}>
                  <option value="all">همهٔ تاریخچه</option>
                  <option value="today">امروز</option>
                  <option value="yesterday">دیروز</option>
                  <option value="7">7 روز اخیر</option>
                  <option value="30">30 روز اخیر</option>
                  <option value="current">پنجرهٔ فعلی</option>
                  <option value="previous">پنجرهٔ قبلی</option>
                  <option value="custom">تاریخ دلخواه میلادی</option>
                </select>
                <input name="start" type="date" />
                <input name="end" type="date" />
                <select name="key">
                  {[...new Set<string>(s.series.map((v: any) => v.k))].map(
                    (k) => (
                      <option key={k}>{k}</option>
                    ),
                  )}
                </select>
              </>,
              (x) => call("filter", x),
            )}
          </details>
        )}
        {s.previous != null && [0, 2].includes(tab) && (
          <p>
            توکن‌های دورهٔ قبل {num(s.previous)} • تغییر{" "}
            {num(s.total - s.previous)}
          </p>
        )}
        {msg && (
          <section role="status">
            <bdi>{msg}</bdi> <button onClick={() => say("")}>بستن</button>
          </section>
        )}
        {(wizard ?? !s.config.finished) && tab === 0 && (
          <Setup s={s} call={call} done={() => setWizard(false)} />
        )}
        {s.scope === "unresolved" && (
          <p className="orange">
            حساب تعیین نشده است. برای پایش سهمیه، برنامه را با شناسهٔ مستقل حساب
            اجرا کنید.
          </p>
        )}
        {tab === 0 && (
          <>
            <section className="hero">
              <div
                className="ring"
                style={{
                  background:
                    "conic-gradient(var(--green) " +
                    (w ? Math.max(0, 100 - w.used / 100) : 0) +
                    "%,var(--line) 0)",
                }}
              >
                <div>
                  <h2>{pct(local?.available)}</h2>ماندهٔ حساب
                </div>
              </div>
              <div>
                مصرف رسمی کل حساب<h2>{pct(w?.used)}</h2>
                <small>
                  تا بازنشانی{" "}
                  {w
                    ? num(Math.max(0, Math.ceil((w.reset - now) / 60000))) +
                      " دقیقه"
                    : "—"}
                </small>
                <p>پایان برآوردی {date(w?.eta)}</p>
              </div>
              <div>
                اتصال به Codex<h3>{s.provider}</h3>
                <small>آخرین نمونه {date(w?.t)}</small>
                <p>{s.watch ? "پایش روشن" : "پایش خاموش"}</p>
              </div>
            </section>
            {budgets}
            {!w && (
              <section>
                آخرین سهمیهٔ رسمی در دسترس نیست. نمونه‌های تاریخی را در پنجره‌های
                سهمیه ببینید. <button onClick={() => go(13)}>بازیابی</button>
                {action("اتصال به Codex", "poll")}
              </section>
            )}
            <div className="cards">
              <section>
                توکن‌های مشاهده‌شده در سوابق<h2>{num(s.total)}</h2>
                <small>
                  {s.stats.sessions} نشست • {s.stats.broken} ناپیوستگی
                </small>
                {local && (
                  <>
                    <p>
                      توکن‌های این دستگاه در بازهٔ رسمی {num(local.tokens)} •{" "}
                      {local.observed.sessions} نشست منطبق
                    </p>
                    {local.reason && <p>{local.reason}</p>}
                    {local.ignoredDips > 0 && (
                      <p>
                        افت موقت یک واحدی میان دو نمونه برابر در محاسبه کنار
                        گذاشته شد. نمونه اصلی در تاریخچه موجود است.
                      </p>
                    )}
                    {local.pending.sessions > 0 && (
                      <>
                        <p>
                          سوابق محلی بدون انتساب •{" "}
                          {num(local.pending.sums?.[0])} توکن •{" "}
                          {local.pending.sessions} نشست • آخرین فعالیت{" "}
                          {date(local.pending.last)}
                        </p>
                        <button
                          onClick={() =>
                            call("confirmHistory", { key: local.key })
                          }
                        >
                          بررسی و تأیید سوابق همین حساب و دستگاه
                        </button>
                      </>
                    )}
                    {local.confirmed && (
                      <button
                        onClick={() =>
                          call("confirmHistory", {
                            key: local.key,
                            remove: true,
                          })
                        }
                      >
                        لغو تأیید سوابق
                      </button>
                    )}
                    {[local.observed, local.pending].map(
                      (a: any, i: number) =>
                        a.sessions > 0 && (
                          <details key={i}>
                            <summary>
                              {i ? "بدون انتساب" : "مشاهدهٔ محلی"} • {w.k} •{" "}
                              {date(a.first)} تا {date(a.last)}
                            </summary>
                            <p>
                              ورودی {num(a.sums?.[1])} • کش {num(a.sums?.[2])} •
                              خروجی {num(a.sums?.[3])} • {a.models.join("، ")}
                            </p>
                            <p>
                              {a.count} اختلاف معتبر • مبنا و رخدادهای عبوری از
                              مرز حساب نشده‌اند.
                            </p>
                            {(i ? a.groups : local.groups).map(
                              (g: any, j: number) => (
                                <p key={j}>
                                  نشست/مدل {j + 1} • {g.m} • {date(g.t)} تا{" "}
                                  {date(g.last)} • ورودی {num(g.d[1])} • کش{" "}
                                  {num(g.d[2])} • خروجی {num(g.d[3])} • کل{" "}
                                  {num(g.d[0])} • تخمین {pct(g.estimate)} •{" "}
                                  {i ? "نامشخص" : local.confidence}
                                </p>
                              ),
                            )}
                          </details>
                        ),
                    )}
                    <details>
                      <summary>
                        نمونه‌های تاریخی {local.history} • خط زمانی سازگار{" "}
                        {local.timeline.length}
                      </summary>
                      {local.timeline.map((r: any) => (
                        <p key={r.t}>
                          {date(r.t)} • {pct(r.used)} •{" "}
                          {r.source === "official" ? "زنده" : "تاریخی"}
                        </p>
                      ))}
                    </details>
                  </>
                )}
              </section>
              <section>
                روند روزانه • 14 روز دارای داده
                <div className="bars">
                  {days.map(([day, n]) => (
                    <i
                      key={day}
                      title={day + " • " + num(n)}
                      style={{ height: Math.max(2, (n / peak) * 65) }}
                    />
                  ))}
                </div>
              </section>
            </div>
            {local?.estimate != null && w.used > 0 && !local.conflict && (
              <section>
                سهم تخمینی این دستگاه از مصرف رسمی
                <progress max={w.used} value={local.estimate} />
              </section>
            )}
            <h3>آخرین فعالیت‌ها</h3>
            {history}
            {notice}
          </>
        )}
        {tab === 1 && (
          <>
            {grid(
              "شناسهٔ دستگاه|آخرین ارتباط|وضعیت|مالک",
              s.devices.map((d: any) => [
                <>
                  <bdi>{d.name || d.id}</bdi>
                  {form(
                    "تغییر نام",
                    <input required name="name" maxLength={48} />,
                    (x) => call("rename", { id: d.id, name: x.name }),
                  )}
                  {d.id !== s.id && action("حذف", "remove", d.id)}
                </>,
                date(d.seen),
                now - d.seen < 100000 ? "آنلاین" : "آفلاین",
                <select
                  aria-label="مالک"
                  value={d.owner ?? ""}
                  onChange={(e) =>
                    call("owner", {
                      id: d.id,
                      owner: e.target.value === "" ? null : +e.target.value,
                    })
                  }
                >
                  <option value="">نامعلوم</option>
                  {names.map((n, i) => (
                    <option key={n} value={i}>
                      {n}
                    </option>
                  ))}
                </select>,
              ]),
            )}
            <p>
              شناسهٔ محلی <bdi>{s.id}</bdi>
            </p>
          </>
        )}
        {tab === 2 && (
          <>
            <section>
              <details>
                <summary>دوره‌های حساب • اولین و آخرین مشاهده</summary>
                {s.local.periods.map((r: any) => (
                  <p key={r.k + r.reset}>
                    {r.k} • بازنشانی {date(r.reset)} • {date(r.first)} (
                    {pct(r.initial)}) تا {date(r.t)} ({pct(r.used)}) • {r.n}{" "}
                    نمونه • آخرین منبع{" "}
                    {r.source === "official" ? "رسمی" : "تاریخی"}
                  </p>
                ))}
              </details>
              <details>
                <summary>
                  جزئیات مشاهده‌شدهٔ نشست و مدل در محدودهٔ انتخابی
                </summary>
                {s.stats.breakdown.map((r: any, i: number) => (
                  <p key={i}>
                    {r.id?.slice(0, 8)} • {r.m} • {r.reasoning ?? "—"} •{" "}
                    {r.speed ?? "—"} • {date(r.t)} تا {date(r.last)} •{" "}
                    {r.source} • کل {num(r.d[0])}، ورودی {num(r.d[1])}، کش{" "}
                    {num(r.d[2])}، خروجی {num(r.d[3])}، استدلال {num(r.d[4])} •
                    سهم تخمینی در کل بازهٔ رسمی جاری{" "}
                    {pct(
                      local?.groups.find(
                        (g: any) => g.session === r.id && g.m === r.m,
                      )?.estimate,
                    )}
                  </p>
                ))}
              </details>
            </section>
            <section>
              نشست {s.stats.sessions} • از {date(s.stats.first)} تا{" "}
              {date(s.stats.end)}
              <p>
                مبنای بدون زمان {num(s.stats.baseline)} • ناپیوستگی{" "}
                {s.stats.broken}
              </p>
              {grid(
                "نوع|توکن",
                s.stats.sums.map((n: number, i: number) => [
                  ["کل", "ورودی", "کش", "خروجی", "استدلال"][i],
                  num(n),
                ]),
              )}
            </section>
            {history}
            <h3>نسبت ورودی به خروجی</h3>
            <section>
              ورودی {num(s.stats.sums[1])} • خروجی {num(s.stats.sums[3])}
              <progress
                max={Math.max(1, s.stats.sums[1] + s.stats.sums[3])}
                value={s.stats.sums[1]}
              />
            </section>
            {grid("ماه|توکن", Object.entries(s.stats.months).reverse())}
            <h3>فاصله‌های بدون مشاهده بیش از یک روز</h3>
            {grid(
              "شروع|پایان",
              s.stats.gaps.map(([a, b]: number[]) => [date(a), date(b)]),
            )}
            <section>
              روند هفتگی
              <div className="bars">
                {Object.entries(s.weeks)
                  .slice(-16)
                  .map(([k, v]) => (
                    <i
                      key={k}
                      title={k + " • " + num(Number(v))}
                      style={{
                        height: Math.max(
                          1,
                          (65 * Number(v)) /
                            Math.max(
                              1,
                              ...(Object.values(s.weeks) as number[]),
                            ),
                        ),
                      }}
                    />
                  ))}
              </div>
            </section>
            {grid("هفته از شنبه|توکن", Object.entries(s.weeks).reverse())}
            {grid("روز میلادی تهران|توکن", Object.entries(s.days).reverse())}
          </>
        )}
        {tab === 3 && (
          <>
            {budgets}
            <section key={w?.k}>
              سهم شخصی برای {w?.k || "پنجره‌های جدید"}
              {form(
                "ذخیره",
                <input
                  required
                  name="blue"
                  type="number"
                  step=".01"
                  min=".01"
                  max="99.99"
                  defaultValue={limit / 100}
                />,
                (x) =>
                  w
                    ? call("budget", { k: w.k, blue: Math.round(x.blue * 100) })
                    : call("personal", {
                        name: s.config.name,
                        blue: Math.round(x.blue * 100),
                      }),
              )}
              <p>
                بودجه برحسب واحد درصد است. مقدار منفی نشان‌دهندهٔ عبور از بودجه
                است.
              </p>
            </section>
          </>
        )}
        {tab === 4 &&
          grid(
            "مدل|توکن مشاهده‌شده",
            Object.entries(s.models).map(([k, v]) => [
              k,
              num(Number(v)),
              <progress value={Number(v)} max={Math.max(1, s.total)} />,
            ]),
          )}
        {tab === 5 && (
          <>
            {action("خواندن رسمی", "poll")}
            <h3>اعتبار جداگانه</h3>
            {s.credits.length ? (
              grid("پنجره|ماندهٔ اعتبار", s.credits)
            ) : (
              <p>ماندهٔ اعتبار گزارش نشده است.</p>
            )}
            <h3>سهمیهٔ حساب</h3>
            {grid(
              "شناسه و مدت به دقیقه|مصرف|بازنشانی|نمونه",
              s.windows.map((v: any) => [
                v.k,
                pct(v.used),
                date(v.reset),
                date(v.t),
              ]),
            )}
            <h3>تاریخی و دستی</h3>
            {grid(
              "پنجره|آخرین زمان|مصرف|بازنشانی",
              Object.values(
                Object.fromEntries(
                  s.series
                    .filter((r: any) => r.source === "history")
                    .map((r: any) => [r.k + "-" + r.reset, r]),
                ),
              )
                .reverse()
                .map((r: any) => [r.k, date(r.t), pct(r.used), date(r.reset)]),
            )}
            {grid(
              "منبع|پنجره|زمان|مصرف",
              s.history.map((v: any) => [
                v.source === "manual" ? "دستی" : "تاریخچه",
                v.k,
                date(v.t),
                pct(v.used),
              ]),
            )}
            {form(
              "ثبت دستی",
              <>
                <input required name="k" placeholder="پنجره" />
                <input
                  required
                  name="used"
                  type="number"
                  min="0"
                  max="100"
                  step=".01"
                  placeholder="درصد"
                />
              </>,
              (x) => call("manual", { k: x.k, used: Math.round(x.used * 100) }),
            )}
          </>
        )}
        {(tab === 6 || tab === 7) && (
          <>
            {budgets}
            {notice}
            <section>
              کیفیت شواهد {local?.confidence || "شواهد ناکافی"} • آغاز بازه{" "}
              {date(local?.start)}
              <p>
                میزان باقی‌مانده پس از کسر برآورد این دستگاه می‌تواند شامل Work،
                فضای ابری، تأخیر گزارش یا دستگاه‌های دیگر باشد.
              </p>
            </section>
            {grid(
              "پنجره|زمان|برآورد دستگاه",
              s.trends.map(([k, t, n]: any[]) => [k, date(t), pct(n)]),
            )}
          </>
        )}
        {tab === 8 && (
          <section>
            <Pair s={s} call={call} />
            <h3>{s.network}</h3>صف ارسال {s.pending} • پیشرفت ارسال{" "}
            {s.localCount
              ? pct(
                  Math.round(
                    (10000 * (s.localCount - s.pending)) / s.localCount,
                  ),
                )
              : "—"}{" "}
            {action("خروجی آماری", "export")}
            {action("ورود آمار", "import")}
            <p>
              گزینه‌های پیشرفته به‌صورت پیش‌فرض خاموش‌اند. برای راه‌اندازی گروه،
              ابتدا نقش دلخواه را انتخاب کنید.
            </p>
            {!s.paired &&
              form(
                "ذخیرهٔ نقش",
                <select name="mode" defaultValue={s.mode}>
                  <option value="standalone">مستقل</option>
                  <option value="server">مرکزی</option>
                  <option value="remote">گردآورنده</option>
                  <option value="offline">آفلاین</option>
                </select>,
                (x) =>
                  call("setup", {
                    mode: x.mode,
                    name: s.config.name || "این رایانه",
                    owner: 0,
                    blue: s.config.blue || 5000,
                  }),
              )}
          </section>
        )}
        {tab === 9 && (
          <>
            <section>
              <h3>ارزیابی شواهد</h3>رسمی {pct(w?.used)} • تخصیص نیافته{" "}
              {local?.residual == null
                ? interval(local?.bounds?.other)
                : pct(local.residual)}{" "}
              • توکن {num(s.total)}
              <p>
                پوشش اختلاف شمارنده{" "}
                {s.count
                  ? pct(Math.round((10000 * (s.count - s.missing)) / s.count))
                  : "—"}{" "}
                • تکمیل ارسال{" "}
                {s.localCount && s.mode === "remote"
                  ? pct(Math.round(10000 * (1 - s.pending / s.localCount)))
                  : "—"}
              </p>
              <p>خطای واقعی دستگاه بدون مرجع مستقل قابل اندازه‌گیری نیست.</p>
            </section>
            {budgets}
            {grid("منبع|شواهد", [
              ["Codex محلی", num(s.total) + " توکن مشاهده‌شده در مجموعه"],
              ["Codex Cloud", "بدون شاهد مستقل"],
              ["ChatGPT Work", "تفکیک دستگاه در دسترس نیست"],
              [
                "سایر فعالیت‌های مشاهده‌شده",
                s.analytics.length + " گزارش کاربر",
              ],
              ["نامعلوم", pct(local?.residual)],
            ])}
            <section>
              <h3>ثبت دستی از گزارش مجاز</h3>
              <p>مقادیر زیر به توکن یا درصد دستگاه تبدیل نمی‌شوند.</p>
              {form(
                "ثبت مقدار مستقل",
                <>
                  <select name="kind">
                    <option value="Work">ChatGPT Work</option>
                    <option value="Cloud">Codex Cloud</option>
                    <option value="Other">سایر</option>
                  </select>
                  <input
                    name="amount"
                    required
                    type="number"
                    min="0"
                    step="any"
                    placeholder="مقدار"
                  />
                  <select name="unit">
                    <option value="credit">اعتبار</option>
                    <option value="usd">دلار</option>
                    <option value="token">توکن</option>
                    <option value="percent">درصد</option>
                  </select>
                </>,
                (x) => call("external", x),
              )}
              {grid(
                "زمان ثبت|منبع دستی|مقدار|واحد",
                s.external.map((r: any) => [
                  date(r.t),
                  r.kind,
                  r.amount,
                  (
                    {
                      credit: "اعتبار",
                      usd: "دلار",
                      token: "توکن",
                      percent: "درصد",
                    } as Record<string, string>
                  )[r.unit],
                ]),
              )}
            </section>
            <section>
              <h3>کالیبراسیون داوطلبانه</h3>
              <p>
                پایش و سهمیهٔ رسمی را فعال کنید. در هر دوره فقط همین دستگاه و یک
                مدل مجاز است. حداقل سه دورهٔ آموزشی هم‌مدل در ۳۰ روز گذشته لازم
                است. ارزیابی را جدا انجام دهید.
              </p>
              {s.calibration ? (
                <>
                  {action("پایان و اعتبارسنجی", "end")}
                  {action("لغو دوره", "discard")}
                </>
              ) : (
                <>
                  {action("آغاز آموزش", "begin", { k: w?.k, train: true })}
                  {action("آغاز ارزیابی", "begin", { k: w?.k, train: false })}
                </>
              )}
              <p>
                آموزش {local?.training ?? 0} • ارزیابی مستقل {local?.tests ?? 0}{" "}
                • میانگین خطای مطلق{" "}
                {local?.mae != null ? num(local.mae / 100) + " واحد درصد" : "—"}{" "}
                • آخرین دوره {date(local?.last)}
              </p>
              {grid(
                "پایان|مدل|نوع|توکن|تغییر رسمی|تأخیر تقریبی به ثانیه",
                s.local.samples.map((r: any) => [
                  date(r.end),
                  r.model,
                  r.train ? "آموزش" : "ارزیابی",
                  num(r.tokens),
                  pct(r.actual),
                  num(Math.round(r.delay / 1000)),
                ]),
              )}
            </section>
            {action("ورود گزارش کاربر CSV", "analytics")}
            <p>
              پیام‌های گزارش رسمی انتخابی و {num(s.total)} توکن مشاهده‌شده در کل
              تاریخچه واحدهای متفاوتی دارند. هیچ‌یک به درصد رسمی تبدیل نمی‌شود.
            </p>
            {grid(
              "زمان ورود|پیام|ابزار|GPT|پروژه",
              s.analytics.map((r: any) => [
                date(r.t),
                r.messages,
                r.tool_messages,
                r.gpt_messages,
                r.project_messages,
              ]),
            )}
            {action("ورود مجموعهٔ ارزیابی و آموزش", "calibrate")}
            <p>خطا برحسب صدم واحد درصد است. بدون دادهٔ مستقل، دقت نامشخص است.</p>
            {grid(
              "مدل|آموزش|ارزیابی|میانگین قدر مطلق خطا|خطای جهت‌دار",
              s.metrics.map((m: any) => [
                m.model,
                m.train,
                m.test,
                num(m.mae),
                num(m.bias),
              ]),
            )}
          </>
        )}
        {tab === 10 && (
          <>
            {action("خروجی CSV روزانه", "csv")}
            {reports}
            <section>
              پوشش اختلاف شمارنده{" "}
              {s.count
                ? pct(Math.round(((s.count - s.missing) * 10000) / s.count))
                : "—"}{" "}
              • شمارنده‌های بدون اختلاف معتبر {s.missing} از {s.count} • نسبت
              نامعلوم{" "}
              {w?.used && local?.residual != null
                ? pct(Math.round((local.residual * 10000) / w.used))
                : "—"}
            </section>
          </>
        )}
        {tab === 11 && (
          <>
            <section>
              <h3>تنظیمات شخصی</h3>
              {form(
                "تغییر فضای حساب",
                <input
                  name="scope"
                  required
                  defaultValue={s.scope}
                  dir="ltr"
                />,
                (x) => call("switch", x.scope),
              )}
              <p>
                برای هر حساب یک شناسهٔ لاتین مستقل به کار ببرید. پس از تغییر حساب
                Codex، پایش را متوقف و فضای حساب برنامه را هم تغییر دهید.
              </p>
              {form(
                "ذخیرهٔ ترجیحات",
                <>
                  <label>
                    منطقهٔ زمانی{" "}
                    <input
                      name="zone"
                      defaultValue={s.config.zone || "Asia/Tehran"}
                    />
                  </label>
                  <p>
                    <label>
                      <input
                        type="checkbox"
                        name="alerts"
                        defaultChecked={s.config.alerts !== false}
                      />{" "}
                      اعلان‌ها
                    </label>
                    {[50, 70, 85, 95, 100, 101].map((n) => (
                      <label key={n}>
                        <input
                          type="checkbox"
                          name={"t" + n}
                          defaultChecked={
                            !s.config.thresholds ||
                            s.config.thresholds.includes(n)
                          }
                        />
                        {n === 101 ? "بیش از بودجه" : n + "٪"}
                      </label>
                    ))}
                  </p>
                  <label>
                    <input
                      type="checkbox"
                      name="tray"
                      defaultChecked={s.config.tray !== false}
                    />{" "}
                    ادامهٔ پایش فعال با بستن پنجره
                  </label>
                </>,
                (x) =>
                  call("preferences", {
                    zone: x.zone,
                    tray: !!x.tray,
                    alerts: !!x.alerts,
                    thresholds: [50, 70, 85, 95, 100, 101].filter(
                      (n) => x["t" + n],
                    ),
                  }),
              )}
              {form(
                "فاصلهٔ خواندن به ثانیه",
                <input
                  name="period"
                  type="number"
                  min="60"
                  max="3600"
                  defaultValue={s.config.period}
                />,
                (x) =>
                  call("config", { coverage: 0, period: Number(x.period) }),
              )}
              {action(
                s.startup ? "غیرفعال‌کردن شروع خودکار" : "شروع همراه ویندوز",
                "startup",
                !s.startup,
              )}
              {action(
                s.config.resume
                  ? "لغو ادامهٔ خودکار"
                  : "ادامهٔ پایش فعال پس از اجرا",
                "background",
                !s.config.resume,
              )}
              <p>
                پوشهٔ داده <bdi>{s.data}</bdi>
              </p>
              <button
                onClick={() => {
                  setWizard(true);
                  go(0);
                }}
              >
                پروفایل و راه‌اندازی
              </button>
            </section>
            <section>
              <h3>گزینه‌های پیشرفته</h3>
              <button onClick={() => go(1)}>دستگاه‌ها • {online} آنلاین</button>
              <button onClick={() => go(8)}>
                همگام‌سازی اختیاری و انتقال آفلاین
              </button>
            </section>
          </>
        )}
        {tab === 12 && (
          <section>
            موارد کیفیت داده {s.issues}
            <p>پایگاه محلی در مسیر انتخابی • بازگردانی در حساب تازه</p>
            {action("آزمون سلامت", "check")}
            {action("پشتیبان", "backup")}
            {action("بازگردانی", "restore")}
          </section>
        )}
        {tab === 13 && (
          <>
            <section>
              <h3>۱ • بررسی منابع</h3>
              <p>
                فقط نشست‌ها و بایگانی محلی را با مجوز بخوانید. برای نسخهٔ کپی،
                پوشهٔ اختصاصی را انتخاب کنید.
              </p>
              {action("بازیابی محلی", "scan")}
              {action("انتخاب پشتیبان", "backupFolder")}
              <h3>۲ • پایش رخدادهای جدید</h3>
              {action(
                s.watch ? "توقف" : "شروع پایش",
                s.watch ? "stop" : "watch",
              )}{" "}
              {s.busy
                ? "در حال بررسی"
                : s.lastReport?.length === 0
                  ? "منبع پیدا نشد"
                  : ""}
            </section>
            {reports}
          </>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
