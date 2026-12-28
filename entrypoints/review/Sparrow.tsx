import { SPARROW_SHAPES, SPARROW_VIEW_BOX } from '@/lib/sparrow';

/** The sparrow of tsbird in front of its sky. It hops once for good news, and keeps hopping while it works. */
export function Perch({ hops }: { hops?: 'once' | 'on' }) {
	return (
		<span className="perch" data-hops={hops}>
			<svg className="sparrow" viewBox={SPARROW_VIEW_BOX} aria-hidden="true">
				{SPARROW_SHAPES.map(({ d, fill }) => (
					<path key={d} d={d} fill={fill} stroke="none" />
				))}
			</svg>
		</span>
	);
}
