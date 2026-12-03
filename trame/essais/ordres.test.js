import { test } from 'node:test'
import assert   from 'node:assert/strict'
import { order_between } from '../trame.js'
import { est_ordre }     from '../scripts/ordres.js'

test('un ordre entre deux autres', () =>
{
    const a = order_between()
    const b = order_between(a, null)
    const c = order_between(null, a)
    const d = order_between(c, a)
    assert.ok(c < d && d < a && a < b)
    for (const ordre of [ a, b, c, d ])
        assert.ok(est_ordre(ordre))
})

test('insertions répétées au début, à la fin et au milieu', () =>
{
    let liste = [ order_between() ]
    for (let i = 0; i < 500; i++)
    {
        liste.push(order_between(liste.at(-1), null))
        liste.unshift(order_between(null, liste[0]))
        const k = 1 + Math.floor(Math.random() * (liste.length - 1))
        liste.splice(k, 0, order_between(liste[k - 1], liste[k]))
    }
    for (let i = 1; i < liste.length; i++)
        assert.ok(liste[i - 1] < liste[i], `${liste[i - 1]} < ${liste[i]}`)
    assert.ok(liste.every(est_ordre))
    assert.ok(Math.max(...liste.map(o => o.length)) < 40)
})

test('ordres invalides refusés', () =>
{
    assert.throws(() => order_between('V', 'A'))
    assert.throws(() => order_between('V0', null))
    assert.throws(() => order_between('a-b', null))
})
