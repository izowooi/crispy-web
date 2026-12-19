import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import CopyLinkButton from "@/components/copy-link-button";

describe("CopyLinkButton", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function stubClipboard(writeText: (text: string) => Promise<void>) {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  }

  it("현재 사이트 주소 기준의 아카이브 링크를 복사한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);

    render(<CopyLinkButton id="abc-123" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "링크 복사" }));
    });

    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/archive/abc-123`);
  });

  it("복사 후 완료 상태를 보여주고 잠시 뒤 원래대로 돌아온다", async () => {
    vi.useFakeTimers();
    stubClipboard(vi.fn().mockResolvedValue(undefined));

    render(<CopyLinkButton id="abc-123" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "링크 복사" }));
    });
    expect(screen.getByRole("button", { name: "링크 복사됨" })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByRole("button", { name: "링크 복사" })).toBeInTheDocument();
  });

  it("클립보드 API가 거부되면 execCommand로 복사한다", async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    const execCommand = vi.fn().mockReturnValue(true);
    document.execCommand = execCommand;

    render(<CopyLinkButton id="abc-123" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "링크 복사" }));
    });

    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(screen.getByRole("button", { name: "링크 복사됨" })).toBeInTheDocument();
  });

  it("복사에 실패하면 실패 상태를 알린다", async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    document.execCommand = vi.fn().mockReturnValue(false);

    render(<CopyLinkButton id="abc-123" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "링크 복사" }));
    });

    expect(screen.getByRole("button", { name: "복사 실패" })).toBeInTheDocument();
  });
});
