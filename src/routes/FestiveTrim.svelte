<!--
@component
Christmas trim for a nav pill in the root layout: a cap of snow along its top
edge and a string of lights hanging from its bottom edge, the bulbs twinkling.
Place it as a direct child of a `position: sticky` / `relative` pill, so it
rides along as the pill sticks.

Like Snowfall.svelte, always rendered and shown by CSS alone under
`html[data-theme='christmas']`, so it never flashes in for other palettes.
Under `prefers-reduced-motion` the lights stay lit but stop twinkling.
Decorative: `aria-hidden`, and `pointer-events-none` so it never takes a click.
-->
<script lang="ts">
	// The pill is narrow on a phone, so 16 bulbs bunch up there. Render a full
	// string and a sparser one, and let CSS show whichever fits.
	const COUNTS = { wide: 16, narrow: 8 } as const;
	const COLOURS = ['red', 'gold', 'green', 'blue'] as const;

	// A seeded generator rather than Math.random(), so the server and client
	// render the same string and hydration never shifts it.
	let seed = 0x2f6e2b1;
	const rand = () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const between = (min: number, max: number) => min + rand() * (max - min);

	const WIDTH = 160;

	// Each swag gets its own length (a share of the width) and its own sag depth.
	// A quadratic with both ends at y=1 and its control point at y=c bottoms out
	// at y=(1+c)/2, midway along its span, which is where the bulb hangs.
	const f = (n: number) => n.toFixed(2);

	const buildString = (count: number) => {
		const weights = Array.from({ length: count }, () => between(0.8, 1.4));
		const total = weights.reduce((a, b) => a + b, 0);
		let x = 0;
		const swags = weights.map((w) => {
			const length = (w / total) * WIDTH;
			const control = between(10, 20);
			const swag = { from: x, length, control, bottom: (1 + control) / 2 };
			x += length;
			return swag;
		});

		const wire =
			'M0 1' +
			swags
				.map((s) => ` Q${f(s.from + s.length / 2)} ${f(s.control)} ${f(s.from + s.length)} 1`)
				.join('');

		// The delays and durations are scattered too, so neighbours never pulse in step.
		const bulbs = swags.map((s, i) => ({
			left: ((s.from + s.length / 2) / WIDTH) * 100,
			top: s.bottom * 10,
			colour: COLOURS[i % COLOURS.length],
			tilt: between(-12, 12),
			duration: between(1.4, 2.6),
			delay: -between(0, 2.1)
		}));
		return { wire, bulbs };
	};

	const strings = [
		{ name: 'wide', ...buildString(COUNTS.wide) },
		{ name: 'narrow', ...buildString(COUNTS.narrow) }
	];
</script>

<div
	class="festive-trim pointer-events-none absolute inset-0"
	data-slot="festive-trim"
	aria-hidden="true"
>
	<!-- The snow cap: a mound across the top, with a few drips over the edge. -->
	<svg
		class="snow-cap absolute inset-x-5 -top-1.5 h-3 w-[calc(100%-2.5rem)]"
		viewBox="0 0 200 12"
		preserveAspectRatio="none"
	>
		<path
			d="M0 7 C10 3 25 2 40 3 C55 1 70 2 85 3 C100 1 120 2 135 3 C150 1 170 2 185 3 C192 4 197 5 200 7
			   C196 8 190 7 184 7 C182 7 181 11 178 11 C175 11 175 7 172 7 L130 7
			   C127 7 126 10 123 10 C120 10 120 7 117 7 L70 7 C67 7 66 12 63 12 C60 12 60 7 57 7
			   L25 7 C22 7 21 10 18 10 C15 10 15 7 12 7 C8 7 3 8 0 7 Z"
		/>
	</svg>

	<!-- The string of lights. -->
	{#each strings as string (string.name)}
		<div class="string string-{string.name} absolute inset-x-7 top-full -mt-px h-2.5">
			<svg
				class="absolute inset-0 size-full overflow-visible"
				viewBox="0 0 {WIDTH} 10"
				preserveAspectRatio="none"
			>
				<path class="wire" d={string.wire} vector-effect="non-scaling-stroke" />
			</svg>
			{#each string.bulbs as bulb, i (i)}
				<span
					class="bulb bulb-{bulb.colour}"
					style:left="{bulb.left}%"
					style:top="{bulb.top}%"
					style:rotate="{bulb.tilt}deg"
					style:animation-duration="{bulb.duration}s"
					style:animation-delay="{bulb.delay}s"
				></span>
			{/each}
		</div>
	{/each}
</div>

<style>
	.festive-trim {
		display: none;
	}

	:global(html[data-theme='christmas']) .festive-trim {
		display: block;
	}

	/* Below Tailwind's `sm` (640px) show the sparse string; from there up, the full one. */
	.string-narrow {
		display: block;
	}

	.string-wide {
		display: none;
	}

	@media (min-width: 640px) {
		.string-narrow {
			display: none;
		}

		.string-wide {
			display: block;
		}
	}

	.snow-cap {
		fill: var(--snow-cap);
		filter: drop-shadow(0 1px 1px var(--scrim));
	}

	.wire {
		fill: none;
		stroke: var(--bulb-wire);
		stroke-width: 1.5px;
	}

	.bulb {
		position: absolute;
		/* Set inline to the bottom of that bulb's own sag. */
		top: 50%;
		width: 6px;
		height: 9px;
		margin-left: -3px;
		transform-origin: 50% 0;
		border-radius: 50% 50% 50% 50% / 40% 40% 60% 60%;
		background: var(--bulb);
		box-shadow: 0 0 6px 1px var(--bulb);
		animation-name: twinkle;
		animation-timing-function: ease-in-out;
		animation-iteration-count: infinite;
		animation-direction: alternate;
	}

	/* The socket the bulb screws into. */
	.bulb::before {
		content: '';
		position: absolute;
		top: -2px;
		left: 1px;
		width: 4px;
		height: 3px;
		border-radius: 1px;
		background: var(--bulb-wire);
	}

	.bulb-red {
		--bulb: var(--bulb-red);
	}
	.bulb-gold {
		--bulb: var(--bulb-gold);
	}
	.bulb-green {
		--bulb: var(--bulb-green);
	}
	.bulb-blue {
		--bulb: var(--bulb-blue);
	}

	@keyframes twinkle {
		from {
			opacity: 1;
			box-shadow: 0 0 7px 2px var(--bulb);
		}
		to {
			opacity: 0.45;
			box-shadow: 0 0 2px 0 var(--bulb);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.bulb {
			animation: none;
		}
	}
</style>
