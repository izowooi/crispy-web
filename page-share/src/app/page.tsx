export const runtime = "edge";

import type { Archive } from "@/types/archive";
import { isAdminSession } from "@/lib/admin";
import { createServerClient } from "@/lib/supabase";
import ArchiveRowActions from "@/components/archive-row-actions";
import AdminUpload from "@/components/admin-upload";
import CopyLinkButton from "@/components/copy-link-button";

async function getArchives(admin: boolean): Promise<Archive[]> {
  const supabase = createServerClient();
  let query = supabase
    .from("ps_archives")
    .select("id, title, original_url, storage_path, file_size, created_at, is_private, deleted_at")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (!admin) {
    query = query.eq("is_private", false);
  }

  const { data, error } = await query;
  if (error) return [];
  return data ?? [];
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default async function HomePage() {
  const admin = await isAdminSession();
  const archives = await getArchives(admin);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="text-2xl font-bold">아카이브 목록</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          총 {archives.length}개 · 크롬 익스텐션으로 페이지를 저장하세요
        </p>
      </div>

      {admin && (
        <div className="mb-6">
          <AdminUpload />
        </div>
      )}

      {archives.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 py-16 text-center text-gray-400 dark:border-gray-700 dark:text-gray-500">
          <p className="text-4xl mb-4">📭</p>
          <p className="text-lg">아직 저장된 페이지가 없습니다.</p>
          <p className="mt-1 text-sm">크롬 익스텐션의 &ldquo;Save Page&rdquo; 버튼으로 페이지를 저장해 보세요.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-900">
              <tr>
                <th className="px-4 py-3 text-left font-medium text-gray-500 dark:text-gray-400">제목</th>
                <th className="px-4 py-3 text-left font-medium text-gray-500 dark:text-gray-400 hidden md:table-cell">원본 URL</th>
                <th className="px-4 py-3 text-right font-medium text-gray-500 dark:text-gray-400 hidden sm:table-cell">크기</th>
                <th className="px-4 py-3 text-right font-medium text-gray-500 dark:text-gray-400 hidden sm:table-cell">저장일</th>
                {admin && (
                  <th className="px-4 py-3 text-right font-medium text-gray-500 dark:text-gray-400">관리</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {archives.map((archive) => (
                <tr
                  key={archive.id}
                  className={`hover:bg-gray-50 dark:hover:bg-gray-900/60 transition-colors ${archive.is_private ? "opacity-60" : ""}`}
                >
                  <td className="py-2 pl-4 pr-2 sm:py-3 sm:pr-4">
                    <div className="flex items-center gap-1.5">
                      {archive.is_private && (
                        <span title="비공개" className="shrink-0 text-xs">🔒</span>
                      )}
                      <div className="min-w-0 flex-1">
                        <a
                          href={`/archive/${archive.id}`}
                          className="font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 line-clamp-2 [overflow-wrap:anywhere] sm:line-clamp-1"
                        >
                          {archive.title}
                        </a>
                        {/* 좁은 화면에서는 크기·저장일 열을 숨기고 제목 아래에 보여준다 */}
                        <p className="mt-0.5 text-xs text-gray-400 dark:text-gray-500 sm:hidden">
                          {formatSize(archive.file_size)} · {formatDate(archive.created_at)}
                        </p>
                      </div>
                      <CopyLinkButton id={archive.id} />
                    </div>
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell">
                    <a
                      href={archive.original_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300 truncate block max-w-xs"
                    >
                      {archive.original_url}
                    </a>
                  </td>
                  <td className="px-4 py-3 text-right text-gray-400 dark:text-gray-500 whitespace-nowrap hidden sm:table-cell">
                    {formatSize(archive.file_size)}
                  </td>
                  <td className="px-4 py-3 text-right text-gray-400 dark:text-gray-500 whitespace-nowrap hidden sm:table-cell">
                    {formatDate(archive.created_at)}
                  </td>
                  {admin && (
                    <td className="py-3 pl-1 pr-3 text-right sm:px-4">
                      <ArchiveRowActions id={archive.id} isPrivate={archive.is_private} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
