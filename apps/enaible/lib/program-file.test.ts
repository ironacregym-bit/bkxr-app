import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getDocument: vi.fn(), destroy: vi.fn() }));
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  getDocument: mocks.getDocument,
}));
import { readProgramFile } from "./program-file";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.destroy.mockResolvedValue(undefined);
});

describe("programme file extraction", () => {
  it("extracts bounded PDF text for review without saving the binary", async () => {
    const cleanup = vi.fn();
    mocks.getDocument.mockReturnValue({
      promise: Promise.resolve({ numPages: 1, getPage: async () => ({
        getTextContent: async () => ({ items: [{ str: "Squats", hasEOL: true }, { str: "Rows", hasEOL: false }] }),
        cleanup,
      }) }),
      destroy: mocks.destroy,
    });
    expect(await readProgramFile(new File(["pdf"], "plan.pdf"))).toBe("Squats\nRows");
    expect(cleanup).toHaveBeenCalledOnce();
    expect(mocks.destroy).toHaveBeenCalledOnce();
  });
  it("rejects image-only, oversized and password-protected PDFs", async () => {
    mocks.getDocument.mockReturnValueOnce({
      promise: Promise.resolve({ numPages: 1, getPage: async () => ({ getTextContent: async () => ({ items: [] }), cleanup: vi.fn() }) }),
      destroy: mocks.destroy,
    }).mockReturnValueOnce({ promise: Promise.resolve({ numPages: 31 }), destroy: mocks.destroy })
      .mockImplementationOnce(() => ({ promise: Promise.reject(Object.assign(new Error("locked"), { name: "PasswordException" })), destroy: mocks.destroy }));
    const file = new File(["pdf"], "plan.pdf");
    await expect(readProgramFile(file)).rejects.toThrow("No text could be extracted");
    await expect(readProgramFile(file)).rejects.toThrow("30 pages");
    await expect(readProgramFile(file)).rejects.toThrow("Password-protected");
    expect(mocks.destroy).toHaveBeenCalledTimes(3);
  });
  it("rejects invalid text and files exceeding the size limit", async () => {
    await expect(readProgramFile(new File(["\0"], "plan.txt"))).rejects.toThrow("plain text");
    await expect(readProgramFile(new File([new Uint8Array(5_000_001)], "plan.pdf"))).rejects.toThrow("5 MB");
  });
});
