import { SPARROW_SHAPES, SPARROW_VIEW_BOX } from '@/lib/sparrow';

/** The sparrow of tsbird in front of its sky. */
export function Perch() {
	return (
		<span className="perch">
			<svg className="sparrow" viewBox={SPARROW_VIEW_BOX} aria-hidden="true">
				{SPARROW_SHAPES.map(({ d, fill }) => (
					<path key={d} d={d} fill={fill} stroke="none" />
				))}
			</svg>
		</span>
	);
}
