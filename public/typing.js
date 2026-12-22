// 타자왕: 따라 칠 문장 모음 (진행자가 종류를 골라요). 서버와 폰이 함께 써요
(function (root) {
  const TYPE_CATS = {
    bible: { n: '성경 구절', e: '📖', list: [      // 개역한글
      ['태초에 하나님이 천지를 창조하시니라', '창세기 1:1'],
      ['여호와는 나의 목자시니 내게 부족함이 없으리로다', '시편 23:1'],
      ['항상 기뻐하라 쉬지 말고 기도하라 범사에 감사하라', '데살로니가전서 5:16-18'],
      ['내게 능력 주시는 자 안에서 내가 모든 것을 할 수 있느니라', '빌립보서 4:13'],
      ['수고하고 무거운 짐 진 자들아 다 내게로 오라', '마태복음 11:28'],
      ['내가 곧 길이요 진리요 생명이니', '요한복음 14:6'],
      ['너는 마음을 다하여 여호와를 의뢰하고 네 명철을 의지하지 말라', '잠언 3:5'],
      ['믿음은 바라는 것들의 실상이요 보지 못하는 것들의 증거니', '히브리서 11:1'],
      ['사랑은 오래 참고 사랑은 온유하며', '고린도전서 13:4'],
      ['여호와를 경외하는 것이 지식의 근본이어늘', '잠언 1:7'],
      ['하나님이 세상을 이처럼 사랑하사 독생자를 주셨으니', '요한복음 3:16'],
      ['너희는 먼저 그의 나라와 그의 의를 구하라', '마태복음 6:33'],
      ['주의 말씀은 내 발에 등이요 내 길에 빛이니이다', '시편 119:105'],
      ['교만은 패망의 선봉이요 거만한 마음은 넘어짐의 앞잡이니라', '잠언 16:18'],
      ['새 계명을 너희에게 주노니 서로 사랑하라', '요한복음 13:34'],
      ['너희는 세상의 빛이라', '마태복음 5:14'],
      ['두려워 말라 내가 너와 함께 함이니라', '이사야 41:10'],
      ['마음의 즐거움은 양약이라도 심령의 근심은 뼈로 마르게 하느니라', '잠언 17:22'],
    ] },
    proverb: { n: '속담', e: '🗣️', list: [
      ['가는 말이 고와야 오는 말이 곱다'], ['낮말은 새가 듣고 밤말은 쥐가 듣는다'], ['세 살 버릇 여든까지 간다'],
      ['천 리 길도 한 걸음부터'], ['원숭이도 나무에서 떨어진다'], ['발 없는 말이 천 리 간다'], ['티끌 모아 태산'],
      ['소 잃고 외양간 고친다'], ['등잔 밑이 어둡다'], ['고래 싸움에 새우 등 터진다'], ['백지장도 맞들면 낫다'],
      ['돌다리도 두들겨 보고 건너라'], ['아니 땐 굴뚝에 연기 날까'], ['하늘이 무너져도 솟아날 구멍이 있다'],
      ['콩 심은 데 콩 나고 팥 심은 데 팥 난다'], ['배보다 배꼽이 더 크다'], ['열 번 찍어 안 넘어가는 나무 없다'],
      ['호랑이도 제 말 하면 온다'], ['꿩 먹고 알 먹는다'], ['고생 끝에 낙이 온다'], ['시작이 반이다'], ['우물 안 개구리'],
    ] },
    maxim: { n: '격언', e: '💡', list: [
      ['시간은 금이다'], ['아는 것이 힘이다'], ['실패는 성공의 어머니'], ['오늘 할 일을 내일로 미루지 말라'],
      ['배움에는 끝이 없다'], ['웃음은 최고의 명약이다'], ['노력은 배신하지 않는다'], ['늦었다고 생각할 때가 가장 빠를 때다'],
      ['작은 습관이 큰 차이를 만든다'], ['건강을 잃으면 모든 것을 잃는다'], ['꿈을 꾸는 사람이 꿈을 이룬다'],
      ['남의 말을 끝까지 들어라'], ['정직은 최선의 방책이다'], ['기회는 준비된 사람에게 온다'], ['감사하는 마음이 행복을 부른다'],
      ['천재는 노력하는 사람을 이길 수 없다'], ['어제보다 나은 오늘을 만들자'], ['말 한마디로 천 냥 빚을 갚는다'],
    ] },
    english: { n: '영어 속담', e: '🔤', list: [
      ['Practice makes perfect.'], ['Time is money.'], ['Where there is a will, there is a way.'], ['Actions speak louder than words.'],
      ['Better late than never.'], ['No pain, no gain.'], ['Rome was not built in a day.'], ['The early bird catches the worm.'],
      ['Honesty is the best policy.'], ['A friend in need is a friend indeed.'], ['Every cloud has a silver lining.'],
      ['Look before you leap.'], ['Two heads are better than one.'], ['Slow and steady wins the race.'], ['Knowledge is power.'],
      ['Easy come, easy go.'], ['Seeing is believing.'], ['All is well that ends well.'],
    ] },
  };
  const TYPE_ORDER = ['proverb', 'bible', 'maxim', 'english', 'mix'];
  const TYPE_NAMES = { mix: { n: '섞어서', e: '🎲' } };
  for (const k in TYPE_CATS) TYPE_NAMES[k] = { n: TYPE_CATS[k].n, e: TYPE_CATS[k].e };
  // 비교할 때: 앞뒤 공백·여러 칸 띄어쓰기·문장부호·대소문자는 따지지 않아요 (글자와 띄어쓰기만 맞으면 OK)
  const typeNorm = s => String(s || '').toLowerCase().replace(/[.,!?;:'"“”‘’·…~\-]/g, '').replace(/\s+/g, ' ').trim();
  const api = { TYPE_CATS, TYPE_ORDER, TYPE_NAMES, typeNorm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TYPING = api;
})(typeof window !== 'undefined' ? window : globalThis);
