# Bus-noti

서울 343번 버스의 실시간 위치와 출발 시각을 안내합니다.

| 모드 | 탑승 정류장 | 방향 |
| --- | --- | --- |
| 출근 07:00–11:00 | 위례신안인스빌.중앙푸르지오 (24411) | 삼성역 |
| 퇴근 16:00–23:00 | 삼성역 (23244) | 위례신안인스빌 |

웹 자동 모드는 매일 기기 시각 기준으로 시작 시각부터 종료 시각 직전까지 적용하며, 그 외에는 수동 모드를 사용합니다. 각 기본 정류장에서 직선거리 1km 이내의 같은 방향 정류장을 직접 고를 수 있습니다. 위치 권한은 선택에 필요하지 않습니다.

프로젝트 폴더에서 `python bus_server.py`을 실행하고 `http://localhost:8000/bus343.html`을 여세요. 기본 지도는 OpenStreetMap입니다. 네이버 지도 Client ID를 입력하면 네이버 지도를 사용하며 인증 실패 시 기본 지도로 전환합니다. 버스 조회에는 서울특별시 [노선정보](https://www.data.go.kr/data/15000193/openapi.do), [버스위치정보](https://www.data.go.kr/data/15000332/openapi.do), [버스도착정보](https://www.data.go.kr/data/15000314/openapi.do) 활용 승인을 받은 공공데이터포털 일반 인증키(Decoding)를 입력하세요. 기존 Cloudflare Worker를 계속 쓰려면 웹 앱의 예제에 맞춰 허용 호스트를 `ws.bus.go.kr`로 바꾸고 프록시 URL을 저장하세요.

Scriptable에서는 `bus343-widget.js`의 `CONFIG.serviceKey`를 입력하세요. 출퇴근 정류장은 기본 설정에 들어 있습니다.

## iPhone에서 열기

Vercel에 배포된 주소를 Safari에서 열고 서울시 버스 API 서비스키를 입력하세요. 네이버 지도를 사용할 경우 네이버 클라우드 Maps의 Web 서비스 URL에 Vercel 도메인을 등록해야 합니다. 기본 버스 조회는 Vercel 함수가 처리합니다.

## 로컬 회귀 테스트

프로젝트 루트에서 Windows PowerShell로 실행합니다. 기존 Chrome, Node.js, 임시 폴더의 playwright-core, Python을 사용합니다. 브라우저 테스트는 서울 API와 위치를 모의 처리하며 실제 인증키를 사용하지 않습니다.

브라우저 테스트만 다시 실행하려면 아래에서 NODE_PATH 설정 후 `node --test dashboard.test.js`를 실행합니다. 위치 허용과 거부 각각에서 이전 응답을 최신 조회 완료 후 전달하고, 이전 조회가 종료된 뒤에도 선택과 안내가 유지되는지 확인합니다.

```powershell
$env:NODE_PATH="$env:TEMP\bus-noti-tests\node_modules"
node --test dashboard.test.js map-focus.test.js
python -B -m unittest test_proxy
```
