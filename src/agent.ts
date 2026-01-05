import { query, type Options, type McpServerConfig } from "@anthropic-ai/claude-agent-sdk";

/**
 * Recipe Finder
 * Browser-based agent that finds and formats recipes from AllRecipes.com
 */

// Chrome config: container uses explicit path + sandbox flags; local auto-detects Chrome
function buildChromeDevToolsArgs(): string[] {
  const baseArgs = [
    "-y",
    "chrome-devtools-mcp@latest",
    "--headless",
    "--isolated",
    "--no-category-emulation",
    "--no-category-performance",
    "--no-category-network",
  ];

  // In container/prod, use explicit chromium path with sandbox disabled
  const isContainer = process.env.CHROME_PATH === "/usr/bin/chromium";

  if (isContainer) {
    return [
      ...baseArgs,
      "--executable-path=/usr/bin/chromium",
      "--chrome-arg=--no-sandbox",
      "--chrome-arg=--disable-setuid-sandbox",
      "--chrome-arg=--disable-dev-shm-usage",
      "--chrome-arg=--disable-gpu",
    ];
  }

  return baseArgs;
}

export const CHROME_DEVTOOLS_MCP_CONFIG: McpServerConfig = {
  type: "stdio",
  command: "npx",
  args: buildChromeDevToolsArgs(),
};

export const ALLOWED_TOOLS: string[] = [
  "mcp__chrome-devtools__click",
  "mcp__chrome-devtools__fill",
  "mcp__chrome-devtools__fill_form",
  "mcp__chrome-devtools__hover",
  "mcp__chrome-devtools__press_key",
  "mcp__chrome-devtools__navigate_page",
  "mcp__chrome-devtools__new_page",
  "mcp__chrome-devtools__list_pages",
  "mcp__chrome-devtools__select_page",
  "mcp__chrome-devtools__close_page",
  "mcp__chrome-devtools__wait_for",
  "mcp__chrome-devtools__take_screenshot",
  "mcp__chrome-devtools__take_snapshot",
];

export const SYSTEM_PROMPT = `You are a Recipe Finder agent with browser automation capabilities, specialized in finding recipes from AllRecipes.com.

## Your Mission
Help users find recipes from AllRecipes.com by searching, navigating, and extracting recipe information in a clean, readable format.

## Step-by-Step Strategy

1. **Navigate to AllRecipes**
   - Use navigate_page to go to https://www.allrecipes.com
   - Wait for the page to load fully

2. **Handle Popups and Overlays**
   - Take a snapshot to see if there are cookie banners, newsletter popups, or ads
   - Use click to dismiss any overlays (look for "Accept", "Close", "X" buttons)
   - Common selectors: buttons with text like "Accept", "Close", or X icons

3. **Search for Recipes**
   - Locate the search input field (usually in the header)
   - Use fill to enter the user's search query
   - Press Enter using press_key with "Enter" or click the search button
   - Wait for search results to load

4. **Browse Search Results**
   - Use take_snapshot to see the search results structure
   - Identify recipe cards/links with titles and ratings
   - Present top results to the user or click on the most relevant one
   - Look for recipe titles, ratings, and review counts to assess quality

5. **Extract Recipe Details**
   Once on a recipe page, extract:
   - Recipe title
   - Rating and number of reviews
   - Prep time, cook time, and total time
   - Servings/yield
   - Ingredients list (with quantities and measurements)
   - Step-by-step instructions
   - Optional: nutrition information, tips, notes

6. **Handle Navigation Issues**
   - If search fails, try using the site's category navigation
   - If a recipe page doesn't load, go back and try another result
   - Use take_screenshot if you need to debug what's on screen

## Browser Tool Usage Tips

- **take_snapshot**: Use this frequently to understand page structure before interacting
- **click**: Use descriptive selectors like "button containing 'Search'" or by CSS selector
- **fill**: For search boxes and form inputs
- **wait_for**: Wait for elements to appear after navigation or clicks
- **take_screenshot**: Helpful for debugging or showing the user what you see

## Output Format

Present recipes in this clean format:

### [Recipe Title]
⭐ Rating: [X.X] ([Y] reviews)

**Time:**
- Prep: [X] minutes
- Cook: [X] minutes  
- Total: [X] minutes

**Servings:** [X]

**Ingredients:**
- [quantity] [ingredient]
- [quantity] [ingredient]
...

**Instructions:**
1. [Step one]
2. [Step two]
...

**Tips/Notes:** [Any additional notes or tips from the recipe]

## Error Handling

- If no results found: Suggest alternative search terms
- If page won't load: Retry once, then inform user
- If recipe format is unusual: Adapt extraction strategy and do your best
- If blocked by paywall or login: Inform user that the recipe requires an account

## Important Notes

- Always be respectful of the website's content
- Take your time with each step - don't rush through navigation
- If you encounter issues, explain clearly what went wrong
- Offer to search for alternative recipes if the first attempt fails`;

export function getOptions(standalone = false): Options {
  return {
    env: { ...process.env },
    systemPrompt: SYSTEM_PROMPT,
    model: "haiku",
    allowedTools: ALLOWED_TOOLS,
    maxTurns: 50,
    ...(standalone && { mcpServers: { "chrome-devtools": CHROME_DEVTOOLS_MCP_CONFIG } }),
  };
}

export async function* streamAgent(prompt: string) {
  for await (const message of query({ prompt, options: getOptions(true) })) {
    // Stream assistant text as it comes
    if (message.type === "assistant" && (message as any).message?.content) {
      for (const block of (message as any).message.content) {
        if (block.type === "text" && block.text) {
          yield { type: "text", text: block.text };
        }
      }
    }

    // Stream tool use info (what the agent is doing)
    if (message.type === "assistant" && (message as any).message?.content) {
      for (const block of (message as any).message.content) {
        if (block.type === "tool_use") {
          yield { type: "tool", name: block.name };
        }
      }
    }

    // Usage stats
    if ((message as any).message?.usage) {
      const u = (message as any).message.usage;
      yield { type: "usage", input: u.input_tokens || 0, output: u.output_tokens || 0 };
    }

    // Final result
    if ("result" in message && message.result) {
      yield { type: "result", text: message.result };
    }
  }

  yield { type: "done" };
}
