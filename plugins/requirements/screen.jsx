// 검토 화면은 계획 4단계에서 만든다. 리치오가 화면 없는 플러그인을 받지 않아 안내 한 줄만 둔다.
export default function Screen({ React, ui }) {
  return (
    <ui.ScreenLayout width="narrow">
      <ui.EmptyState
        title="검토 화면은 아직 없습니다"
        description="비서에게 원문 문서의 요구사항 후보 찾기와 누락 점검을 부탁하세요."
      />
    </ui.ScreenLayout>
  );
}
