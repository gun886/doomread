# doomread

**SNS가 만든 독서 장애에 듣는 ADHD 특효약.**

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · **한국어**

**[바로 써 보기 → miazhang2025.github.io/doomread](https://miazhang2025.github.io/doomread/)**

책 한 권 끝까지 읽기가 점점 어려워진다고 느끼지 않나요? 의지력이 약해져서일까요? 아니요, 이건 시대의 문제예요! 못 이기면 합류하자! 전자책을 올리면 익숙한 게시물로 바꿔 드릴게요. 당신의 집중력과 잠재력이 형식에 갇혀서는 안 되니까요!

doomread는 EPUB와 Markdown 책을 소셜 미디어 피드처럼 보여 주는 전자책 리더입니다. 책 한 권이 계정 하나, 한 장이 게시물 하나이고, 장의 나머지 내용은 답글로 순서대로 이어집니다. 원문은 한 글자도 바꾸지 않습니다. 바뀌는 것은 게시물로 나누는 방식과 레이아웃뿐입니다.

| 추천 | 클래식, 다크 | 카드 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/home.png" width="260" alt="홈 추천 피드와 고정된 소개 게시물"> | <img src="docs/screenshots/chapter-classic-dark.png" width="260" alt="클래식 스타일 다크 테마로 본 《앨리스》의 한 장"> | <img src="docs/screenshots/chapter-cards.png" width="260" alt="카드 스타일로 본 《광인일기》의 한 장"> |

## 기능

- **추천**: 서재에 있는 책에서 무작위로 게시물을 보여 줍니다. 누르면 거기서부터 이어 읽을 수 있습니다.
- **팔로잉**: 내 서재. 최근에 읽은 순서로 정렬됩니다. 책마다 프로필 페이지가 있고, 목차는 고정 게시물입니다.
- **좋아요, 댓글, 공유**: 좋아요는 하이라이트, 댓글은 메모, 공유는 게시물 하나 또는 이어지는 여러 개를 인용 카드 이미지로 만듭니다. 본문 일부를 선택해 그 부분만 하이라이트하거나 메모할 수도 있습니다. 책갈피도 추가할 수 있습니다.
- **메모가 어긋나지 않음**: 하이라이트와 메모는 원문에 고정되어 있어서, 게시물당 글자 수를 바꾸거나 같은 책을 다시 가져와도 위치가 어긋나지 않습니다.
- **읽기 밀도**: 게시물당 100~800자. 한중일 문자는 2자로 계산합니다.
- **세 가지 스타일**: 미니멀, 클래식, 카드. 모두 라이트와 다크 테마가 있습니다(클래식에는 블루그레이도 있음).
- **다섯 가지 표시 언어**: 简体中文, 繁體中文, English, 日本語, 한국어. 책 본문은 번역하지 않습니다.
- **오프라인 지원**: 앱으로 설치(PWA)해서 인터넷 없이도 읽을 수 있습니다.
- **개인정보 보호**: 책과 메모는 브라우저(IndexedDB)에만 저장되고 업로드되지 않습니다. 다른 기기로 옮길 때는 설정에서 JSON 백업을 내보낸 뒤 가져오면 됩니다.

## 지원 형식

- **EPUB 2 / 3**: Standard Ebooks와 프로젝트 구텐베르크 책으로 테스트했습니다. 각주, 시, 표, 삽화를 지원합니다.
- **Markdown**: 하나뿐인 1단계 제목이 책 제목, 그다음 단계 제목이 장이 됩니다. YAML frontmatter(`title`, `author`, `date`, `description`, `cover`), 각주(`[^1]`), GFM 표, `:::poem` 블록을 지원합니다.
- **PDF** 지원은 곧 나옵니다.

## 로컬에서 실행

Node.js 22 이상이 필요합니다.

```sh
npm install
npm run dev        # 개인용: 빈 서재로 시작
npm run dev:demo   # 데모용: 샘플 책이 미리 들어 있음
npm test           # 단위 테스트
npm run build      # 또는 npm run build:demo
```

개인용과 데모용은 같은 코드이며 `VITE_DEMO=true`로 전환합니다(`.env.demo` 참고). 데모용은 처음 열 때 서재에 샘플 책이 있고, 오프라인에서 읽을 수 있도록 캐시합니다.

## 배포

`main`에 push할 때마다 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)이 실행되어 테스트를 돌리고, 데모용을 빌드해서 GitHub Pages에 게시합니다.

처음 배포하기 전에 저장소의 **Settings → Pages → Build and deployment**에서 **Source**를 **GitHub Actions**로 설정하세요.

사이트는 `/<저장소 이름>/` 경로 아래에서 제공됩니다. 워크플로가 `BASE_PATH`로 자동 설정합니다. 다른 곳에 배포할 때는 직접 설정하세요.

## 디렉터리 구조

```
src/core      게시물 분할, 문장 분리, 글자 수 계산, 원문 앵커, 추천 추출
src/parsers   EPUB와 Markdown 파서(Web Worker에서 실행)
src/app       저장(IndexedDB), 서재, 설정, 라우팅
src/ui        페이지와 컴포넌트
src/styles    기본 스타일과 스타일별 스타일시트
src/i18n      표시 언어 번역
```

## 샘플 책

- **《광인일기》** 루쉰, 1918년. 본문은 위키문헌에서 가져왔으며 퍼블릭 도메인입니다.
- **《이상한 나라의 앨리스》** 루이스 캐럴, [Standard Ebooks](https://standardebooks.org/) 판(CC0). 존 테니얼의 삽화를 WebP로 변환했습니다.

## 고지

스타일은 소셜 미디어 앱을 참고했습니다. doomread는 해당 서비스들과 아무런 관련이 없으며, 승인을 받지도 않았습니다.

## 연락처

- Instagram: [@cabbageblame](https://www.instagram.com/cabbageblame/)
- 웹사이트: [cabbageblame.com](https://cabbageblame.com)
- 이메일: [miazhang2025@gmail.com](mailto:miazhang2025@gmail.com)
- GitHub: [miazhang2025/doomread](https://github.com/miazhang2025/doomread)
