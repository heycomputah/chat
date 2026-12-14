import { useEffect, useState } from "react";

/** A clock that ticks each second while `ticking`, for uptimes and elapsed times. */
export const useNow = (ticking: boolean) => {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		if (!ticking) return;
		const interval = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(interval);
	}, [ticking]);
	return now;
};
