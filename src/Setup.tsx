import React, { useState } from "react";
type Props = { s: any; call: (cmd: string, args?: any) => Promise<any> };
export function Pair({ s, call }: Props) {
  const [code, setCode] = useState("");
  return (
    <section>
      <h3>ارتباط خصوصی</h3>
      <p>
        شناسهٔ این دستگاه <bdi>{s.id}</bdi>
      </p>
      {s.scope === "unresolved" ? (
        <p>ابتدا حساب مستقل انتخاب کنید.</p>
      ) : (
        <>
          {s.mode === "server" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const x = Object.fromEntries(new FormData(e.currentTarget));
                const r = await call("invite", x);
                if (r) setCode(r);
              }}
            >
              <label>
                نشانی خصوصی همین رایانه{" "}
                <input name="host" required placeholder="192.168.1.10" />
              </label>
              <label>
                شناسهٔ رایانهٔ دوم <input name="peer" required />
              </label>
              <button>ساخت دعوت محرمانه</button>
              {code && (
                <>
                  <p>این کد را فقط از کانال امن به صاحب دستگاه برسانید.</p>
                  <textarea
                    readOnly
                    dir="ltr"
                    value={code}
                    onFocus={(e) => e.target.select()}
                  />
                  <button type="button" onClick={() => setCode("")}>
                    پنهان کردن
                  </button>
                </>
              )}
            </form>
          )}
          {s.mode === "remote" && !s.paired && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget;
                call("join", new FormData(f).get("code"));
                f.reset();
              }}
            >
              <label>
                کد دعوت{" "}
                <input
                  name="code"
                  type="password"
                  autoComplete="off"
                  required
                />
              </label>
              <button>پیوستن</button>
            </form>
          )}
          <p>{s.network}</p>
          <button onClick={() => call("probe")}>آزمون ارتباط</button>
          {s.paired && (
            <button onClick={() => call("leave")}>قطع و لغو اتصال</button>
          )}
          {s.peers.map((id: string) => (
            <p key={id}>
              <bdi>{id}</bdi>
              <button onClick={() => call("remove", id)}>لغو مجوز</button>
            </p>
          ))}
        </>
      )}
    </section>
  );
}
export function Setup({ s, call, done }: Props & { done: () => void }) {
  const [step, next] = useState(0);
  return (
    <section className="setup">
      <small>راه‌اندازی مستقل • {step + 1} از 4</small>
      <h2>
        {
          [
            "به کوتامیت خوش آمدید",
            "پروفایل و بودجهٔ من",
            "بازیابی تاریخچه و پایش",
            "خلاصهٔ راه‌اندازی",
          ][step]
        }
      </h2>
      {step === 0 && (
        <>
          <p>
            مصرف همین رایانه را بررسی کنید. استفاده از برنامه به دستگاه دیگر یا
            حساب جداگانه نیاز ندارد.
          </p>
          <p>
            محل داده‌ها <bdi>{s.data}</bdi>
          </p>
          <p>
            پشتیبان <bdi>{s.backups}</bdi> • گزارش‌ها <bdi>{s.exportsDir}</bdi>
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              next(1);
            }}
          >
            <button>تأیید مسیرها و شروع</button>
          </form>
        </>
      )}
      {step === 1 && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const x = Object.fromEntries(new FormData(e.currentTarget));
            if (
              await call("personal", {
                name: x.name,
                blue: Math.round(Number(x.blue) * 100),
              })
            )
              next(2);
          }}
        >
          <label>
            نام نمایشی اختیاری
            <input
              name="name"
              maxLength={48}
              defaultValue={s.config.name || ""}
            />
          </label>
          <label>
            درصد بودجهٔ شخصی
            <input
              name="blue"
              type="number"
              step=".01"
              min=".01"
              max="99.99"
              defaultValue={(s.config.blue ?? 5000) / 100}
              required
            />
          </label>
          <button>ذخیره</button>
        </form>
      )}
      {step === 2 && (
        <>
          <p>
            {s.inputs.reduce((n: number, r: any) => n + r.count, 0)} فایل
            شناسایی شد. فقط سوابق متعلق به همین حساب را تأیید کنید. برای حساب
            دیگر از تنظیمات، فضای جدا بسازید.
          </p>
          <button disabled={s.busy} onClick={() => call("scan")}>
            بازیابی سوابق
          </button>
          <button
            disabled={s.busy}
            onClick={() => call(s.watch ? "stop" : "watch")}
          >
            {s.watch ? "توقف" : "شروع پایش"}
          </button>
          <p>
            {s.hasCodex
              ? "Codex روی رایانه شناسایی شد."
              : "Codex پیدا نشد. نصب رسمی یا مسیر برنامه را بررسی کنید."}{" "}
            {s.provider}
          </p>
          {s.canPoll && s.hasCodex ? (
            <button onClick={() => call("poll")}>آزمون خواندن سهمیه</button>
          ) : (
            <p>
              خواندن زنده در این محیط در دسترس نیست. تحلیل سابقه همچنان فعال
              است.
            </p>
          )}
          <button disabled={s.busy} onClick={() => next(3)}>
            ادامه
          </button>
        </>
      )}
      {step === 3 && (
        <>
          <p>
            {s.stats.sessions} نشست • {s.count} رخداد •{" "}
            {s.total.toLocaleString("en-US")} توکن با اختلاف معتبر
          </p>
          <p>
            {s.provider} • {s.stats.broken} ناپیوستگی
          </p>
          <button
            onClick={async () => {
              await call("finish");
              done();
            }}
          >
            باز کردن داشبورد
          </button>
        </>
      )}
      {step > 0 && <button onClick={() => next(step - 1)}>بازگشت</button>}
      <button onClick={done}>بعداً</button>
    </section>
  );
}
