// frontend/components/RecipeCard.js
export default function RecipeCard({ recipe, compact = false }) {
  const nutrition = recipe.nutrition || {}
  const ingredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : []
  const instructions = Array.isArray(recipe.instructions)
    ? recipe.instructions
    : [recipe.instructions].filter(Boolean)

  const ingToShow = compact ? ingredients.slice(0, 5) : ingredients
  const stepsToShow = compact ? instructions.slice(0, 3) : instructions
  const hasMoreIng = compact && ingredients.length > ingToShow.length
  const hasMoreSteps = compact && instructions.length > stepsToShow.length

  const NUTS = [
    ['Calories', 'calories'],
    ['Protein', 'protein'],
    ['Fat', 'fat'],
    ['Carbs', 'carbohydrates'],
  ]

  return (
    <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white/80 dark:bg-gray-900/70 backdrop-blur p-5 shadow-sm">
      <h3 className="text-xl font-semibold tracking-tight text-gray-900 dark:text-gray-100">
        {recipe.title}
      </h3>

      <div className="mt-4 grid gap-6 md:grid-cols-2">
        {/* Ingredients */}
        <div>
          <div className="text-sm font-semibold text-gray-700 dark:text-gray-300">Ingredients</div>
          <ul className="mt-2 list-disc list-inside space-y-1 text-gray-700 dark:text-gray-300">
            {ingToShow.map((it, idx) => <li key={idx}>{it}</li>)}
            {hasMoreIng && (
              <li className="italic text-gray-500 dark:text-gray-400">…and more</li>
            )}
          </ul>
        </div>

        {/* Nutrition */}
        <div>
          <div className="text-sm font-semibold text-gray-700 dark:text-gray-300">Nutrition</div>

          {/* Auto-fit grid; each pill can wrap content without overlapping */}
          <ul className="mt-3 grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(140px,1fr))]">
            {NUTS.map(([label, key]) => (
              <li
                key={key}
                className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/70 px-3 py-2"
              >
                <div className="text-[12px] text-gray-600 dark:text-gray-300">{label}</div>
                <div className="mt-0.5 font-semibold text-gray-900 dark:text-gray-100 whitespace-normal break-words hyphens-auto leading-snug">
                  {String(nutrition[key] ?? '—')}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Instructions */}
      <div className="mt-5">
        <div className="text-sm font-semibold text-gray-700 dark:text-gray-300">Instructions</div>
        <ol className="mt-2 list-decimal list-inside space-y-1 text-gray-700 dark:text-gray-300">
          {stepsToShow.map((s, i) => (
            <li key={i} className="leading-relaxed">{s}</li>
          ))}
          {hasMoreSteps && (
            <li className="italic text-gray-500 dark:text-gray-400">
              …and {instructions.length - stepsToShow.length} more step(s)
            </li>
          )}
        </ol>
      </div>
    </div>
  )
}
