"""Works out where each stroke lands on the board so the marks in the mockup line up with the pieces. Design-only."""
import json, math, sys
def mark(px, py, rot, s, c, yo=0, L=1.75, port=False, extra=0):
    a = math.radians(rot); X = px+(c*s)*math.cos(a)-yo*s*math.sin(a); Y = py+(c*s)*math.sin(a)+yo*s*math.cos(a); t = a+math.pi/2+math.radians(extra)
    if port: X, Y, t = Y, -X, t-math.pi/2
    return [(X+5.6)/11.2, (Y+3.6)/7.2, t, L*365.7]
j = [0, 2, -1.5, 1, -2, 1.5, -1, 2]
egg = lambda x, y, s, c0, n, p=False: [mark(x-.22, y, -7, s, c0+.2*i, -.12+.05*(i % 3), 1.75+.2*(i % 2), p, j[i % 8]) for i in range(n+1)]
FX = lambda u: (u-.46)*4.7
out = {'cut': egg(-3.2, -1.45, .84, .55, 4), 'after': egg(-3.2, -1.45, .84, .35, 6)+[mark(-1.15, .45, 12, 1, 0, 0, 1.5)], 'portrait_after': egg(-1.15, -1.0, .84, .35, 6, True)}
out['all'] = egg(-3.2, -1.45, .84, .35, 5)+out['after'][7:]+[mark(-3.0, 1.7, 5, .88, FX(u), 0, 2.2, False, e) for u, e in ((.30, 1), (.45, -2), (.60, 2), (.75, -1))]+[mark(1.62, 1.98, 0, .74, c, -.1, 2.3) for c in (-.1, .2)]+[mark(4.2, 1.45, 84, .86, c, 0, 2.0) for c in (-.38, .02)]+[mark(3.35, -1.85, 5, .72, -1.1+.13*i, 0, 1.7+.15*(i % 3), False, j[i % 8]) for i in range(9)]
out['all'] += [mark(.40, -1.6, 80, .88, -.55+.17*i, 0, 1.6+.15*(i % 2), False, j[i % 8]) for i in range(7)]
out['fish_tail'] = [mark(-1.22, 1.75, 4, 1, 0, 0, 1.9)]; out['fish_head'] = out['fish_tail']+[mark(-4.52, 1.55, 5, 1, 0, 0, 1.9)]; out['fish_fold'] = out['fish_head']+[mark(-2.85, .28, 3, 1, 0, 0, 1.9)]
out['fish_leap'] = out['fish_fold']
json.dump(out, open(sys.argv[1]+'/cuts.json', 'w'))
