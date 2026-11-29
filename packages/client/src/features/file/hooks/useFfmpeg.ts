import type { InstallProgress } from "@computah/files";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useContext, useState } from "react";
import { ClientContext } from "#client/client.ts";
import { SurfaceUtils } from "#client/features/agent/utils/SurfaceUtils.ts";
import { FfmpegUtils } from "#client/features/file/utils/FfmpegUtils.ts";
import { FileConvertService } from "#core/features/file/services/FileConvertService.ts";

export const ffmpegStatusQueryKey = ["useFfmpeg", "status"] as const;

/**
 * The ffmpeg media is converted with for models that can't read it, and what
 * can be done about it: look again, or install the machine's own.
 */
export const useFfmpeg = () => {
	const client = useContext(ClientContext);
	const native = client.ffmpeg?.native;

	const getReport = async (refresh = false) => {
		try {
			const [nativeStatus, active] = await Promise.all([
				native?.status({ refresh }),
				FileConvertService.getFfmpeg().status({ refresh }),
			]);
			return FfmpegUtils.report({ native: nativeStatus, active });
		} catch (error) {
			return SurfaceUtils.failed(error);
		}
	};

	const ffmpegStatus = useQuery({
		queryKey: ffmpegStatusQueryKey,
		queryFn: () => getReport(),
		staleTime: Infinity,
		refetchOnWindowFocus: false,
		refetchOnReconnect: false,
	});

	/**
	 * Lets go of what was found and looks again. What could not be converted
	 * before is converted again next time, by whatever is found now.
	 */
	const refresh = async () => {
		const report = await getReport(true);
		FileConvertService.clear();
		client.queryClient.setQueryData(ffmpegStatusQueryKey, report);
		return report;
	};

	const recheckFfmpeg = useMutation({ mutationFn: refresh });

	const [installProgress, setInstallProgress] =
		useState<InstallProgress | null>(null);

	/** Installs the machine's ffmpeg; answers what to tell the user, if anything. */
	const installFfmpeg = useMutation({
		mutationFn: async () => {
			if (!native?.install) throw new Error("Nothing to install here");
			try {
				const result = await native.install({
					onProgress: setInstallProgress,
				});
				await refresh();
				return SurfaceUtils.installed(result);
			} finally {
				setInstallProgress(null);
			}
		},
	});

	return { ffmpegStatus, recheckFfmpeg, installFfmpeg, installProgress };
};
