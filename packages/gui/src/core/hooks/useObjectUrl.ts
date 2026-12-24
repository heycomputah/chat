import { useEffect, useState } from "react";

/** A URL for `blob`, for as long as it is shown; null until there is one. */
export const useObjectUrl = (blob: Blob) => {
	const [url, setUrl] = useState<string | null>(null);

	useEffect(() => {
		const created = URL.createObjectURL(blob);
		// biome-ignore lint/nursery/useReactCompiler: the URL is a resource made and revoked with the effect.
		setUrl(created);
		return () => {
			setUrl(null);
			URL.revokeObjectURL(created);
		};
	}, [blob]);

	return url;
};
