import { useState } from 'react';
import { inKakao, isIos, isStandalone } from '../lib/device.ts';
import { prefs, store } from '../lib/store.ts';
import { build } from '../lib/telemetry.ts';
import { promptInstall, useInstallable } from '../lib/install.ts';

function Switch({ label, note, on, set }: { label: string; note?: string; on: boolean; set: (on: boolean) => void }) {
  const [value, setValue] = useState(on);
  return (
    <label className="row"><span>{label}{note && <small>{note}</small>}</span>
      <input type="checkbox" role="switch" checked={value} onChange={(e) => { setValue(e.target.checked); set(e.target.checked); }} /></label>
  );
}

export function More({ admin, go }: { admin: boolean; go: (path: string) => void }) {
  const installable = useInstallable();
  return (
    <main className="page more">
      <header className="page-top"><h1>더보기</h1></header>
      <section>
        <Switch label="끝나면 다음 영상으로" note="끄면 같은 영상을 되풀이해요" on={prefs.autoNext} set={(on) => { prefs.autoNext = on; }} />
        <Switch label="데이터 아끼기" note="늘 낮은 화질로 봐요" on={prefs.dataSaver} set={(on) => { prefs.dataSaver = on; }} />
        <Switch label="어두운 화면" on={document.documentElement.classList.contains('dark')} set={(on) => { store.set('theme', on ? 'dark' : 'light'); document.documentElement.classList.toggle('dark', on); }} />
      </section>
      {!isStandalone() && (
        <section>
          <h2>홈 화면에 두기</h2>
          {inKakao ? <p className="note">카카오톡 안에서는 추가할 수 없어요. 오른쪽 아래 메뉴에서 "다른 브라우저로 열기"를 눌러 주세요.</p>
            : isIos ? <p className="note">Safari의 공유 버튼을 누르고 "홈 화면에 추가"를 고르면 앱처럼 열려요.</p>
            : installable ? <button className="button" onClick={() => void promptInstall()}>홈 화면에 추가</button>
            : <p className="note">브라우저 메뉴에서 "홈 화면에 추가"나 "앱 설치"를 고르면 앱처럼 열려요.</p>}
        </section>
      )}
      <section>
        <h2>영상 관리</h2>
        <button className="row" onClick={() => go('/admin')}><span>{admin ? '올리기와 편집' : '암호 입력하기'}<small>{admin ? '올리기, 고치기, 이용 통계' : '올리거나 고치려면 암호가 필요해요'}</small></span>›</button>
      </section>
      <p className="note fine">화면을 고치려고 재생 오류와 속도, 기기 종류를 기록해요. 이름이나 위치는 모으지 않아요.<br />버전 {build}</p>
    </main>
  );
}
